// Geometry helpers: polyline coding, distances along a path, simplification.
export type LatLng = [number, number];

export function decodePolyline(s: string, precision = 5): LatLng[] {
  let i = 0, lat = 0, lng = 0;
  const out: LatLng[] = [], f = Math.pow(10, precision);
  while (i < s.length) {
    for (let k = 0; k < 2; k++) {
      let r = 0, sh = 0, b: number;
      do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
      const v = (r & 1) ? ~(r >> 1) : (r >> 1);
      if (k === 0) lat += v; else lng += v;
    }
    out.push([lat / f, lng / f]);
  }
  return out;
}

export function encodePolyline(pts: LatLng[]): string {
  let out = "", pl = 0, pg = 0;
  for (const [la, lo] of pts) {
    const a = Math.round(la * 1e5), b = Math.round(lo * 1e5);
    for (let v of [a - pl, b - pg]) {
      v = v < 0 ? ~(v << 1) : v << 1;
      while (v >= 0x20) { out += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
      out += String.fromCharCode(v + 63);
    }
    pl = a; pg = b;
  }
  return out;
}

/** Douglas-Peucker in degrees */
export function simplify(pts: LatLng[], eps = 4e-5): LatLng[] {
  if (pts.length < 3) return pts;
  const a = pts[0], b = pts[pts.length - 1];
  let best = 0, idx = 0;
  const dx = b[1] - a[1], dy = b[0] - a[0], len = Math.hypot(dx, dy);
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const d = len === 0 ? Math.hypot(p[0] - a[0], p[1] - a[1]) : Math.abs(dy * (p[1] - a[1]) - dx * (p[0] - a[0])) / len;
    if (d > best) { best = d; idx = i; }
  }
  if (best <= eps) return [a, b];
  return simplify(pts.slice(0, idx + 1), eps).slice(0, -1).concat(simplify(pts.slice(idx), eps));
}

export function cumDist(pts: LatLng[]): number[] {
  const c = [0];
  for (let i = 1; i < pts.length; i++) {
    const dy = (pts[i][0] - pts[i - 1][0]) * 111320;
    const dx = (pts[i][1] - pts[i - 1][1]) * 111320 * Math.cos(pts[i][0] * Math.PI / 180);
    c.push(c[i - 1] + Math.hypot(dx, dy));
  }
  return c;
}

export interface PathPoint { lat: number; lng: number; /** compass bearing in degrees, clockwise from north */ brg: number | null }

export function pointAt(pts: LatLng[], cum: number[], frac: number): PathPoint {
  const total = cum[cum.length - 1];
  if (pts.length < 2 || total === 0) return {lat: pts[0][0], lng: pts[0][1], brg: null};
  const d = frac * total;
  let i = 1;
  while (i < cum.length - 1 && cum[i] < d) i++;
  const a = pts[i - 1], b = pts[i], span = cum[i] - cum[i - 1] || 1;
  const t = Math.min(1, Math.max(0, (d - cum[i - 1]) / span));
  const lat = a[0] + (b[0] - a[0]) * t, lng = a[1] + (b[1] - a[1]) * t;
  const brg = (Math.atan2((b[1] - a[1]) * Math.cos(lat * Math.PI / 180), b[0] - a[0]) * 180 / Math.PI + 360) % 360;
  return {lat, lng, brg};
}

/** gentle acceleration and braking */
export const ease = (f: number) => 0.35 * f + 0.65 * (f * f * (3 - 2 * f));
