import {describe, expect, it, beforeEach} from "vitest";
import {ingest, trips, vehicleNow, prune, ApiSegment} from "./trips";
import {decodePolyline, encodePolyline} from "./geo";

const T0 = Date.parse("2026-12-07T08:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
function seg(depMin: number, arrMin: number, from: string, to: string, delayMin = 0): ApiSegment {
  return {
    mode: "SUBURBAN", realTime: true, routeColor: "009edd",
    departure: iso(T0 + (depMin + delayMin) * 60000), arrival: iso(T0 + (arrMin + delayMin) * 60000),
    scheduledDeparture: iso(T0 + depMin * 60000), scheduledArrival: iso(T0 + arrMin * 60000),
    from: {name: from, stopId: from, lat: 50.1 + depMin / 100, lon: 8.6},
    to: {name: to, stopId: to, lat: 50.1 + arrMin / 100, lon: 8.6},
    trips: [{tripId: "t1", routeShortName: "S4"}],
  };
}

describe("vehicleNow", () => {
  beforeEach(() => trips.clear());

  it("waits at the platform after the predicted departure", () => {
    ingest([seg(0, 4, "A", "B")]);
    const v = vehicleNow(trips.get("t1")!, T0 + 30000)!;
    expect(v.moving).toBe(false);
    expect(v.at).toBe("A");
  });

  it("moves after the hold and arrives on time", () => {
    ingest([seg(0, 4, "A", "B")]);
    const t = trips.get("t1")!;
    const mid = vehicleNow(t, T0 + 150000)!;
    expect(mid.moving).toBe(true);
    expect(mid.lat).toBeGreaterThan(50.1);
    expect(mid.lat).toBeLessThan(50.14);
    expect(mid.brg).toBeCloseTo(0, 0); // heading north
    const end = vehicleNow(t, T0 + 4 * 60000)!;
    expect(end.lat).toBeCloseTo(50.14, 5);
  });

  it("hold is at most half the segment time", () => {
    ingest([seg(0, 1, "A", "B")]);
    const v = vehicleNow(trips.get("t1")!, T0 + 31000)!;
    expect(v.moving).toBe(true);
  });

  it("reports delay at the next stop", () => {
    ingest([seg(0, 4, "A", "B", 3)]);
    const v = vehicleNow(trips.get("t1")!, T0 + 6 * 60000)!;
    expect(v.delay).toBeCloseTo(3);
  });

  it("prunes finished segments", () => {
    ingest([seg(0, 4, "A", "B")]);
    prune(T0 + 10 * 60000);
    expect(trips.size).toBe(0);
  });
});

describe("polyline", () => {
  it("round-trips", () => {
    const pts: [number, number][] = [[50.11397, 8.67874], [50.11462, 8.68699], [50.1, 8.7]];
    expect(decodePolyline(encodePolyline(pts))).toEqual(pts);
  });
});

import {formatHash, parseHash} from "./hash";
describe("hash", () => {
  it("round-trips view and trip", () => {
    const v = {zoom: 14.25, lat: 50.11, lng: 8.68, bearing: -30, pitch: 45, trip: "20261206_19:20_x#y&z", follow: true};
    const p = parseHash(formatHash(v))!;
    expect(p).toMatchObject({zoom: 14.25, lat: 50.11, lng: 8.68, bearing: -30, pitch: 45, trip: v.trip, follow: true});
  });
  it("ignores garbage", () => {
    expect(parseHash("#foo")).toBeNull();
    expect(parseHash("")).toBeNull();
    expect(parseHash("#12/999/8")).toBeNull();
  });
});
