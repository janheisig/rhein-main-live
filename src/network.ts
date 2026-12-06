// Line network: built-in Rhein-Main network (public/network.json) plus the self-drawing
// network, which remembers every stretch a vehicle has driven outside the built-in area.
import type {FeatureCollection, LineString, Point} from "geojson";
import {decodePolyline, encodePolyline, LatLng, simplify} from "./geo";
import {cleanName, inStatic, Mode, ModeKey} from "./config";
import type {ApiSegment} from "./trips";

export interface NetData { lines: Record<string, {c: string; m: ModeKey}>; edges: [string, string[]][]; stations: [string, number, number, string, number][] }
export interface Station { name: string; lat: number; lng: number; modes: string; nl: number; dyn?: boolean }

const swap = (p: LatLng): [number, number] => [p[1], p[0]];

// ---------- stations (shared by static and learned) ----------
export const stations: Station[] = [];
const byName = new Map<string, Station[]>();
const suffixCount = new Map<string, number>();
function indexStation(st: Station) {
  const m = / \(([^()]+)\)$/.exec(st.name);
  if (m) suffixCount.set(m[1], (suffixCount.get(m[1]) || 0) + 1);
  let a = byName.get(st.name); if (!a) byName.set(st.name, a = []); a.push(st);
}
function unindexStation(st: Station) {
  const i = stations.indexOf(st); if (i >= 0) stations.splice(i, 1);
  const a = byName.get(st.name); if (a) a.splice(a.indexOf(st), 1);
}
/** "Bad Vilbel (Hessen)" -> "Bad Vilbel" when the suffix is common */
function displayName(st: Station) {
  const m = / \(([^()]+)\)$/.exec(st.name);
  return m && (suffixCount.get(m[1]) || 0) >= 12 ? st.name.slice(0, m.index) : st.name;
}
export function stationsGeoJSON(): FeatureCollection<Point> {
  return {type: "FeatureCollection", features: stations.map(st => {
    const rail = /[SUR]/.test(st.modes);
    const kind = rail ? "rail" : st.modes.includes("T") ? "tram" : "bus";
    return {type: "Feature", geometry: {type: "Point", coordinates: [st.lng, st.lat]},
      properties: {name: displayName(st), modes: st.modes, kind, big: rail && st.nl >= 3, rank: (rail ? 100 : 0) + st.nl}};
  })};
}

// ---------- static network ----------
let staticFC: FeatureCollection<LineString> = {type: "FeatureCollection", features: []};
export function loadStatic(net: NetData) {
  for (const [poly, ls] of net.edges) {
    const coords = decodePolyline(poly).map(swap), n = ls.length;
    ls.forEach((l, i) => {
      const info = net.lines[l]; if (!info) return;
      staticFC.features.push({type: "Feature", geometry: {type: "LineString", coordinates: coords},
        properties: {c: info.c, m: info.m, k: i - (n - 1) / 2}});
    });
  }
  for (const [name, lat, lng, modes, nl] of net.stations) { const st = {name, lat, lng, modes, nl}; stations.push(st); indexStation(st); }
}
export const staticGeoJSON = () => staticFC;

// ---------- self-drawing network ----------
const DYN_MAX_EDGES = 9000, DYN_MAX_STATIONS = 7000, DYN_MAX_AGE = 60 * 864e5, KEY = "rml.dyn";
interface DynEdge { k: string; pair: string; l: string; c: string; m: ModeKey; p: string; t: number; coords?: [number, number][] }
interface DynStation { k: string; name: string; lat: number; lng: number; modes: string; nl: number; t: number; st?: Station }
export const dyn = {edges: new Map<string, DynEdge>(), stations: new Map<string, DynStation>(), dirty: false, version: 0};

function addDynStation(rec: DynStation) {
  const near = (byName.get(rec.name) || []).find(o => Math.hypot((o.lat - rec.lat) * 111, (o.lng - rec.lng) * 71) < 0.4);
  if (near) {
    for (const c of rec.modes) if (!near.modes.includes(c)) near.modes += c;
    near.nl = Math.max(near.nl, rec.nl); rec.st = near;
  } else {
    rec.st = {name: rec.name, lat: rec.lat, lng: rec.lng, modes: rec.modes, nl: rec.nl, dyn: true};
    stations.push(rec.st); indexStation(rec.st);
  }
  dyn.stations.set(rec.k, rec);
}

export function learn(s: ApiSegment, m: Mode, line: string, color: string, pts: LatLng[]) {
  const fk = s.from.parentId || s.from.stopId, tk = s.to.parentId || s.to.stopId;
  if (!fk || !tk || fk === tk) return;
  if ("SUT".includes(m.key) && inStatic((s.from.lat + s.to.lat) / 2, (s.from.lon + s.to.lon) / 2)) return;
  const now = Date.now(), pair = fk < tk ? fk + "|" + tk : tk + "|" + fk, k = line + "#" + pair;
  const e = dyn.edges.get(k);
  if (e) e.t = now;
  else {
    dyn.edges.set(k, {k, pair, l: line, c: color, m: m.key, p: encodePolyline(simplify(fk < tk ? pts : pts.slice().reverse())), t: now});
    dyn.version++;
  }
  for (const [p, key] of [[s.from, fk], [s.to, tk]] as const) {
    const r = dyn.stations.get(key);
    if (r) {
      r.t = now;
      if (!r.modes.includes(m.key)) { r.modes += m.key; if (r.st && !r.st.modes.includes(m.key)) r.st.modes += m.key; dyn.version++; }
      continue;
    }
    addDynStation({k: key, name: cleanName(p.name), lat: +p.lat.toFixed(5), lng: +p.lon.toFixed(5), modes: m.key, nl: 1, t: now});
    dyn.version++;
  }
  dyn.dirty = true;
}

/** learned edges as GeoJSON; lines sharing a stretch get side-by-side offsets */
export function dynGeoJSON(): FeatureCollection<LineString> {
  const pairs = new Map<string, DynEdge[]>();
  for (const e of dyn.edges.values()) { let a = pairs.get(e.pair); if (!a) pairs.set(e.pair, a = []); a.push(e); }
  const features: FeatureCollection<LineString>["features"] = [];
  for (const arr of pairs.values()) {
    arr.sort((a, b) => a.l.localeCompare(b.l, "de", {numeric: true}));
    arr.forEach((e, i) => {
      e.coords ||= decodePolyline(e.p).map(swap);
      features.push({type: "Feature", geometry: {type: "LineString", coordinates: e.coords}, properties: {c: e.c, m: e.m, k: i - (arr.length - 1) / 2}});
    });
  }
  return {type: "FeatureCollection", features};
}

function evictDyn() {
  const cut = Date.now() - DYN_MAX_AGE;
  const old = [...dyn.edges.values()].sort((a, b) => a.t - b.t);
  for (let i = 0; i < old.length && (old[i].t < cut || dyn.edges.size > DYN_MAX_EDGES); i++) { dyn.edges.delete(old[i].k); dyn.version++; }
  const olds = [...dyn.stations.values()].sort((a, b) => a.t - b.t);
  for (let i = 0; i < olds.length && (olds[i].t < cut || dyn.stations.size > DYN_MAX_STATIONS); i++) {
    const r = olds[i]; dyn.stations.delete(r.k); dyn.version++;
    if (r.st?.dyn && ![...dyn.stations.values()].some(o => o.st === r.st)) unindexStation(r.st);
  }
}
const serialize = () => JSON.stringify({v: 1,
  e: [...dyn.edges.values()].map(r => [r.k, r.pair, r.l, r.c, r.m, r.p, Math.round(r.t / 6e4)]),
  s: [...dyn.stations.values()].map(r => [r.k, r.name, r.lat, r.lng, r.modes, r.nl, Math.round(r.t / 6e4)])});

export function saveDyn(force = false) {
  if (!dyn.dirty && !force) return;
  evictDyn();
  try { localStorage.setItem(KEY, serialize()); dyn.dirty = false; }
  catch {
    // storage full: drop the oldest third and try once more
    const old = [...dyn.edges.values()].sort((a, b) => a.t - b.t);
    old.slice(0, Math.ceil(old.length / 3)).forEach(e => dyn.edges.delete(e.k));
    dyn.version++;
    try { localStorage.setItem(KEY, serialize()); dyn.dirty = false; } catch { /* give up */ }
  }
}
export function loadDyn() {
  let d: {v: number; e?: [string, string, string, string, ModeKey, string, number][]; s?: [string, string, number, number, string, number, number][]} | null = null;
  try { d = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { /* ignore */ }
  if (!d || d.v !== 1) return;
  for (const [k, pair, l, c, m, p, t] of d.e || []) dyn.edges.set(k, {k, pair, l, c, m, p, t: t * 6e4});
  for (const [k, name, lat, lng, modes, nl, t] of d.s || []) addDynStation({k, name, lat, lng, modes, nl, t: t * 6e4});
  dyn.version++;
}
export function resetDyn() {
  dyn.edges.clear();
  for (const r of dyn.stations.values()) if (r.st?.dyn) unindexStation(r.st);
  dyn.stations.clear(); dyn.version++;
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
