// Shareable state in the address: #zoom/lat/lng[/bearing/pitch][&t=<tripId>][&f=1]
export interface ViewState { zoom: number; lat: number; lng: number; bearing: number; pitch: number; trip: string | null; follow: boolean }

export function parseHash(h: string): Partial<ViewState> | null {
  const s = h.replace(/^#/, "");
  if (!s) return null;
  const [pos, ...rest] = s.split("&");
  const out: Partial<ViewState> = {};
  const n = pos.split("/").map(Number);
  if (n.length >= 3 && n.slice(0, 3).every(Number.isFinite) && Math.abs(n[1]) <= 90 && Math.abs(n[2]) <= 180) {
    [out.zoom, out.lat, out.lng] = n;
    out.bearing = Number.isFinite(n[3]) ? n[3] : 0;
    out.pitch = Number.isFinite(n[4]) ? n[4] : 0;
  }
  for (const kv of rest) {
    const i = kv.indexOf("="), k = i < 0 ? kv : kv.slice(0, i), v = i < 0 ? "" : kv.slice(i + 1);
    if (k === "t" && v) { try { out.trip = decodeURIComponent(v); } catch { /* malformed */ } }
    if (k === "f") out.follow = v === "1";
  }
  return Object.keys(out).length ? out : null;
}

export function formatHash(v: ViewState): string {
  let s = `#${v.zoom.toFixed(2)}/${v.lat.toFixed(5)}/${v.lng.toFixed(5)}`;
  const b = Math.round(v.bearing), p = Math.round(v.pitch);
  if (b || p) s += `/${b}/${p}`;
  if (v.trip) s += "&t=" + encodeURIComponent(v.trip);
  if (v.trip && v.follow) s += "&f=1";
  return s;
}
