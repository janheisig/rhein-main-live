// Trip model: segments from Transitous map/trips, position of a vehicle at a given time.
import {cumDist, decodePolyline, ease, LatLng, pointAt} from "./geo";
import {Mode, modeOf, t2ms} from "./config";

/** one stop-to-stop stretch of a trip as delivered by /api/v1/map/trips */
export interface ApiSegment {
  mode: string; polyline?: string; realTime?: boolean; routeColor?: string;
  departure: string; arrival: string; scheduledDeparture: string; scheduledArrival: string;
  from: ApiPlace; to: ApiPlace;
  trips?: {tripId: string; routeShortName?: string}[];
}
export interface ApiPlace { name: string; stopId?: string; parentId?: string; lat: number; lon: number }

export interface Segment {
  dep: number; arr: number; sdep: number; sarr: number;
  from: string; to: string; rt: boolean; pts: LatLng[]; cum: number[];
}
export interface Trip { id: string; line: string; color: string; mode: Mode; segs: Map<string, Segment>; sorted: Segment[] | null }

export interface VehicleState {
  lat: number; lng: number; brg: number | null;
  /** minutes; for a moving train at the next stop, for a waiting train at departure */
  delay: number; rt: boolean; moving: boolean;
  next: string; prev?: string; at?: string;
}

export const trips = new Map<string, Trip>();

export type LearnFn = (s: ApiSegment, m: Mode, line: string, color: string, pts: LatLng[]) => void;

export function ingest(list: ApiSegment[], learn?: LearnFn) {
  for (const s of list) {
    const m = modeOf[s.mode]; if (!m) continue;
    const tr = s.trips && s.trips[0]; if (!tr) continue;
    let t = trips.get(tr.tripId);
    if (!t) {
      t = {id: tr.tripId, line: tr.routeShortName || "?", color: "#" + (s.routeColor || m.col.slice(1)), mode: m, segs: new Map(), sorted: null};
      trips.set(tr.tripId, t);
    }
    const pts: LatLng[] = s.polyline ? decodePolyline(s.polyline) : [[s.from.lat, s.from.lon], [s.to.lat, s.to.lon]];
    if (learn && m.on) learn(s, m, t.line, t.color, pts);
    const seg: Segment = {
      dep: t2ms(s.departure), arr: t2ms(s.arrival), sdep: t2ms(s.scheduledDeparture), sarr: t2ms(s.scheduledArrival),
      from: s.from.name, to: s.to.name, rt: !!s.realTime, pts, cum: cumDist(pts),
    };
    t.segs.set(s.from.stopId + "|" + seg.sdep, seg);
    t.sorted = null;
  }
}

export function prune(now = Date.now()) {
  const cut = now - 4 * 60000;
  for (const [id, t] of trips) {
    for (const [k, s] of t.segs) if (s.arr < cut) t.segs.delete(k);
    t.sorted = null;
    if (!t.segs.size) trips.delete(id);
  }
}

// Departure times in the feed are whole minutes and trains often leave a little after the
// predicted minute. So a train waits at the platform for up to HOLD_MS after its predicted
// departure (at most half the segment time) and then catches up to arrive on time.
export const HOLD_MS = 60000;
const holdOf = (s: Segment) => Math.min(HOLD_MS, Math.max(0, (s.arr - s.dep) * 0.5));

export function vehicleNow(t: Trip, now: number): VehicleState | null {
  if (!t.sorted) t.sorted = [...t.segs.values()].sort((a, b) => a.dep - b.dep);
  const S = t.sorted; if (!S.length) return null;
  for (let i = 0; i < S.length; i++) {
    const s = S[i], d0 = s.dep + holdOf(s);
    if (now >= d0 && now <= s.arr) {
      const f = s.arr > d0 ? (now - d0) / (s.arr - d0) : 1;
      const p = pointAt(s.pts, s.cum, ease(f));
      return {...p, delay: (s.arr - s.sarr) / 60000, next: s.to, prev: s.from, moving: true, rt: s.rt};
    }
    if (now < d0) {
      const prev = S[i - 1];
      if (prev ? now >= prev.arr : d0 - now < 90000) {
        const p = pointAt(s.pts, s.cum, 0);
        return {...p, brg: pointAt(s.pts, s.cum, 0.05).brg, delay: (s.dep - s.sdep) / 60000, next: s.to, prev: s.from, at: s.from, moving: false, rt: s.rt};
      }
      return null;
    }
  }
  const last = S[S.length - 1];
  if (now - last.arr < 40000) {
    const p = pointAt(last.pts, last.cum, 1);
    return {...p, delay: (last.arr - last.sarr) / 60000, next: last.to, at: last.to, moving: false, rt: last.rt};
  }
  return null;
}
