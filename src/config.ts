export const API = "https://api.transitous.org/api";
export const REFRESH_MS = 25000;
export const START: [number, number, number] = [50.1109, 8.6821, 13]; // lat, lng, zoom
export const STYLE_URL = "https://tiles.openfreemap.org/styles/dark";

export type ModeKey = "S" | "U" | "T" | "R" | "B";
export interface Mode { key: ModeKey; label: string; sym: string; col: string; api: string[]; on: boolean }

export const MODES: Mode[] = [
  {key: "S", label: "S-Bahn", sym: "S", col: "#3a9a47", api: ["METRO", "SUBURBAN"], on: true},
  {key: "U", label: "U-Bahn", sym: "U", col: "#1760a8", api: ["SUBWAY"], on: true},
  {key: "T", label: "Tram", sym: "T", col: "#c8102e", api: ["TRAM"], on: true},
  {key: "R", label: "Regio/Fern", sym: "R", col: "#6b7785", api: ["REGIONAL_RAIL", "REGIONAL_FAST_RAIL", "HIGHSPEED_RAIL", "LONG_DISTANCE", "RAIL"], on: false},
  {key: "B", label: "Bus", sym: "B", col: "#8a3f8c", api: ["BUS"], on: false},
];
export const modeOf: Record<string, Mode> = {};
export const modeByKey = {} as Record<ModeKey, Mode>;
for (const m of MODES) { m.api.forEach(a => modeOf[a] = m); modeByKey[m.key] = m; }

/** area covered by the built-in network */
export const STATIC_BOX = [49.80, 8.05, 50.45, 9.25];
export const inStatic = (lat: number, lng: number) =>
  lat > STATIC_BOX[0] && lat < STATIC_BOX[2] && lng > STATIC_BOX[1] && lng < STATIC_BOX[3];

export const store = {
  get<T>(k: string, d: T): T {
    try { const v = localStorage.getItem("rml." + k); return v == null ? d : JSON.parse(v); } catch { return d; }
  },
  set(k: string, v: unknown) { try { localStorage.setItem("rml." + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

export function delayColor(min: number | null): string {
  if (min == null) return "#8c9aaa";
  if (min < 1) return "#3ecf8e";
  if (min < 3) return "#f5c542";
  if (min < 6) return "#ff8a3d";
  return "#ff4d5e";
}
export function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 165 ? "#111111" : "#ffffff";
}
export function rgb(hex: string, a = 255): [number, number, number, number] {
  const n = parseInt(hex.slice(1, 7), 16);
  return [n >> 16, (n >> 8) & 255, n & 255, a];
}
export const cleanName = (n?: string) => (n || "").replace(/^Frankfurt \(Main\)\s*/, "").replace(/^Frankfurt am Main[, -]*/, "");
export const hhmm = (ms: number) => new Date(ms).toLocaleTimeString("de-DE", {hour: "2-digit", minute: "2-digit"});
export const t2ms = (s?: string) => s ? Date.parse(s) : NaN;
