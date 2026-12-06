import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import {API, MODES, ModeKey, REFRESH_MS, START, STYLE_URL, cleanName, delayColor, hhmm, store, t2ms, textOn} from "./config";
import {decodePolyline} from "./geo";
import {ApiSegment, Trip, ingest, prune, trips, vehicleNow} from "./trips";
import {NetData, dyn, dynGeoJSON, learn, loadDyn, loadStatic, resetDyn, saveDyn, staticGeoJSON, stationsGeoJSON} from "./network";
import {addLayers, syncFilters} from "./mapLayers";
import {VehicleLayer} from "./vehicles";

const $ = (id: string) => document.getElementById(id)!;
const touch = matchMedia("(pointer: coarse)").matches;
const layers = {net: true, stations: true, labels: true, ...store.get("layers", {})};
let colorBy: "line" | "delay" = store.get("colorBy", "line");
let lineFilter: Set<string> | null = null;
let selected: Trip | null = null;
let lastOk = 0, loading = false;
{
  const sm = store.get<Record<string, boolean> | null>("modes", null);
  if (sm) MODES.forEach(m => { if (m.key in sm) m.on = !!sm[m.key]; });
}
const activeModes = () => MODES.filter(m => m.on).map(m => m.key as ModeKey);

// ---------- map ----------
const saved = store.get<[number, number, number] | null>("view", null) || START;
const map = new maplibregl.Map({
  container: "map", style: STYLE_URL, center: [saved[1], saved[0]], zoom: saved[2], maxZoom: 18,
  attributionControl: false, dragRotate: true, pitchWithRotate: true, fadeDuration: 0,
});
map.addControl(new maplibregl.AttributionControl({compact: true,
  customAttribution: 'Echtzeit: <a href="https://transitous.org/sources/" target="_blank">Transitous</a> (DELFI/RMV)'}), "bottom-left");
map.addControl(new maplibregl.NavigationControl({visualizePitch: true}), "bottom-right");
map.touchZoomRotate.enableRotation();
map.on("moveend", () => {
  const c = map.getCenter();
  store.set("view", [+c.lat.toFixed(5), +c.lng.toFixed(5), +map.getZoom().toFixed(2)]);
});
// expose for tests and debugging
(window as unknown as {ptl: unknown}).ptl = {map, trips};

let vehicles: VehicleLayer;
let dynShown = -1, stationsShown = -1;

function syncMap() { if (map.getLayer("net-lines")) syncFilters(map, activeModes(), layers); }
function syncDyn() {
  if (dyn.version === dynShown || !map.getSource("dyn")) return;
  dynShown = dyn.version;
  (map.getSource("dyn") as maplibregl.GeoJSONSource).setData(dynGeoJSON());
  if (stationsShown !== dynShown) { stationsShown = dynShown; (map.getSource("stations") as maplibregl.GeoJSONSource).setData(stationsGeoJSON()); }
}

// ---------- data ----------
async function load() {
  if (loading) return; loading = true;
  const b = map.getBounds(), now = Date.now();
  const dLat = (b.getNorth() - b.getSouth()) * .25, dLng = (b.getEast() - b.getWest()) * .25;
  const params = new URLSearchParams({
    min: `${(b.getSouth() - dLat).toFixed(4)},${(b.getWest() - dLng).toFixed(4)}`,
    max: `${(b.getNorth() + dLat).toFixed(4)},${(b.getEast() + dLng).toFixed(4)}`,
    startTime: new Date(now - 2 * 60000).toISOString(),
    endTime: new Date(now + 2.5 * 60000).toISOString(),
    zoom: String(Math.max(10, Math.round(map.getZoom()))),
  });
  try {
    const r = await fetch(`${API}/v1/map/trips?${params}`);
    if (!r.ok) throw new Error("HTTP " + r.status);
    ingest(await r.json() as ApiSegment[], learn); prune();
    lastOk = Date.now();
    $("dot").classList.remove("err");
    refreshItems();
  } catch (e) {
    $("dot").classList.add("err");
    $("st").textContent = "Keine Verbindung zur Datenquelle (" + (e as Error).message + "), neuer Versuch läuft …";
  } finally { loading = false; }
}

// ---------- vehicles ----------
function visibleList(now: number) {
  const out: {t: Trip; v: ReturnType<typeof vehicleNow> & object}[] = [];
  for (const t of trips.values()) {
    if (!t.mode.on) continue;
    if (lineFilter && !lineFilter.has(t.line.toUpperCase())) continue;
    const v = vehicleNow(t, now); if (v) out.push({t, v});
  }
  return out;
}
function refreshItems() {
  if (!vehicles) return;
  const now = Date.now();
  vehicles.setItems(visibleList(now), colorBy, selected ? selected.id : null);
  stats(now);
}
function frame() {
  vehicles.frame(Date.now(), vehicleNow);
  requestAnimationFrame(frame);
}

// ---------- panel ----------
function stats(now: number) {
  $("clock").textContent = new Date(now).toLocaleTimeString("de-DE");
  if (lastOk) $("st").textContent = `Live · aktualisiert vor ${Math.round((now - lastOk) / 1000)} s · ${trips.size} Fahrten geladen`;
  const n = dyn.edges.size;
  $("dynCount").textContent = n ? `Selbst gezeichnet: ${n.toLocaleString("de-DE")} Strecken, ${dyn.stations.size.toLocaleString("de-DE")} Halte.`
    : "Außerhalb von Rhein-Main zeichnet sich das Netz beim Zuschauen selbst.";
  const counts: Record<string, number> = {};
  MODES.forEach(m => counts[m.key] = 0);
  for (const t of trips.values()) if (vehicleNow(t, now)) counts[t.mode.key]++;
  MODES.forEach(m => { const el = document.querySelector(`[data-m="${m.key}"] .n`); if (el) el.textContent = String(counts[m.key]); });

  // statistics for what is on screen
  const bounds = map.getBounds();
  const list = vehicles ? vehicles.items.filter(i => bounds.contains(i.pos)) : [];
  const vis = list.filter(i => i.v.rt);
  const buckets = [0, 0, 0, 0]; let sum = 0;
  for (const i of vis) { const d = Math.max(0, i.v.delay); sum += d; buckets[d < 1 ? 0 : d < 3 ? 1 : d < 6 ? 2 : 3]++; }
  $("sN").textContent = String(list.length);
  $("sP").textContent = vis.length ? Math.round(100 * (buckets[0] + buckets[1]) / vis.length) + " %" : "–";
  $("sA").textContent = vis.length ? (sum / vis.length).toFixed(1).replace(".", ",") + "′" : "–";
  const cols = ["var(--ok)", "var(--warn)", "var(--late)", "var(--bad)"];
  $("bar").innerHTML = vis.length ? buckets.map((b, k) => `<i style="width:${100 * b / vis.length}%;background:${cols[k]}"></i>`).join("") : "";
  const worst = vis.filter(i => i.v.delay >= 2).sort((a, b) => b.v.delay - a.v.delay).slice(0, 6);
  $("worst").innerHTML = worst.length ? "" : `<li style="cursor:default;color:var(--muted)">Keine nennenswerten Verspätungen im Bild.</li>`;
  for (const i of worst) {
    const li = document.createElement("li");
    li.innerHTML = `<span class="sym" style="background:${i.t.color};color:${textOn(i.t.color)};padding:0 4px"></span><span class="t"></span><span class="d" style="color:${delayColor(i.v.delay)}">+${Math.round(i.v.delay)}</span>`;
    (li.children[0] as HTMLElement).textContent = i.t.line;
    (li.children[1] as HTMLElement).textContent = "→ " + cleanName(i.v.next);
    li.onclick = () => { map.flyTo({center: i.pos, zoom: Math.max(map.getZoom(), 14), duration: 800}); select(i.t); };
    $("worst").appendChild(li);
  }
  if (selected) updateInfoLive(now);
}

function buildPanel() {
  const box = $("modes");
  for (const m of MODES) {
    const b = document.createElement("button");
    b.className = "chip"; b.dataset.m = m.key; b.setAttribute("aria-pressed", String(m.on));
    b.innerHTML = `<span class="sym" style="background:${m.col}">${m.sym}</span>${m.label}<span class="n">0</span>`;
    b.onclick = () => {
      m.on = !m.on; b.setAttribute("aria-pressed", String(m.on));
      store.set("modes", Object.fromEntries(MODES.map(x => [x.key, x.on])));
      syncMap(); refreshItems();
    };
    box.appendChild(b);
  }
  const setColor = (c: "line" | "delay") => {
    colorBy = c; store.set("colorBy", c);
    $("cmLine").setAttribute("aria-pressed", String(c === "line")); $("cmDelay").setAttribute("aria-pressed", String(c === "delay"));
    refreshItems();
  };
  setColor(colorBy);
  $("cmLine").onclick = () => setColor("line");
  $("cmDelay").onclick = () => setColor("delay");
  ($("q") as HTMLInputElement).oninput = e => {
    const parts = (e.target as HTMLInputElement).value.toUpperCase().split(/[\s,;]+/).filter(Boolean);
    lineFilter = parts.length ? new Set(parts) : null;
    // switch on the mode of a typed line automatically
    if (lineFilter) for (const t of trips.values()) if (lineFilter.has(t.line.toUpperCase()) && !t.mode.on) {
      t.mode.on = true; document.querySelector(`[data-m="${t.mode.key}"]`)!.setAttribute("aria-pressed", "true"); syncMap();
    }
    refreshItems();
  };
  $("toggle").onclick = () => $("hud").classList.toggle("collapsed");
  $("dynReset").onclick = () => { if (confirm("Selbst gezeichnetes Liniennetz auf diesem Gerät löschen?")) { resetDyn(); syncDyn(); stats(Date.now()); } };
  for (const [id, key] of [["lyNet", "net"], ["lyStations", "stations"], ["lyLabels", "labels"]] as const) {
    $(id).onclick = () => { layers[key] = !layers[key]; $(id).setAttribute("aria-pressed", String(layers[key])); store.set("layers", layers); syncMap(); };
    $(id).setAttribute("aria-pressed", String(layers[key]));
  }
  if (matchMedia("(max-width:640px)").matches) $("hud").classList.add("collapsed");
}

// ---------- selection / trip details ----------
interface StopTime { name: string; departure?: string; arrival?: string; scheduledDeparture?: string; scheduledArrival?: string; cancelled?: boolean }
interface Leg { headsign?: string; agencyName?: string; from: StopTime; to: StopTime; intermediateStops?: StopTime[]; legGeometry?: {points: string; precision?: number} }
let detail: Leg | {error: true} | null = null;
const setRoute = (coords: [number, number][], color: string) =>
  (map.getSource("route") as maplibregl.GeoJSONSource | undefined)?.setData({type: "FeatureCollection",
    features: coords.length ? [{type: "Feature", geometry: {type: "LineString", coordinates: coords}, properties: {c: color}}] : []});

async function select(t: Trip) {
  selected = t; detail = null; setRoute([], "#000");
  renderInfo(); $("info").hidden = false; $("info").scrollTop = 0;
  refreshItems();
  // on phones the panel covers the lower half: move the vehicle into the free upper part
  const v = vehicleNow(t, Date.now()), box = $("info").getBoundingClientRect();
  if (v && box.top > 80 && map.project([v.lng, v.lat]).y > box.top - 40) {
    map.easeTo({center: [v.lng, v.lat], offset: [0, -(innerHeight - box.top) / 2], duration: 500});
  }
  try {
    const r = await fetch(`${API}/v5/trip?tripId=${encodeURIComponent(t.id)}`);
    if (!r.ok) throw new Error();
    const d = await r.json(); const leg: Leg | undefined = d.legs && d.legs[0];
    if (!leg || selected !== t) return;
    detail = leg;
    if (leg.legGeometry?.points) setRoute(decodePolyline(leg.legGeometry.points, leg.legGeometry.precision || 6).map(p => [p[1], p[0]]), t.color);
    renderInfo();
  } catch { if (selected === t) { detail = {error: true}; renderInfo(); } }
}
function deselect() {
  selected = null; detail = null; $("info").hidden = true; $("info").innerHTML = ""; setRoute([], "#000"); refreshItems();
}

function renderInfo() {
  const t = selected; if (!t) return;
  const el = $("info");
  const d = detail && !("error" in detail) ? detail : null;
  el.innerHTML = `
    <div class="ih">
      <span class="big" style="background:${t.color};color:${textOn(t.color)}"></span>
      <div class="dir"><b id="iHead"></b><span id="iSub"></span></div>
      <button class="x" id="iClose" aria-label="Schließen">×</button>
    </div>
    <div class="delaybox">
      <div><b id="iDelay">–</b><span>Verspätung</span></div>
      <div style="min-width:0"><b id="iNext" style="font-size:17px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">–</b><span id="iNextL">Nächster Halt</span></div>
    </div>
    <ol id="stops"></ol>`;
  el.querySelector(".big")!.textContent = t.line;
  $("iHead").textContent = "→ " + (d?.headsign ? cleanName(d.headsign) : "Ziel wird geladen …");
  $("iSub").textContent = t.mode.label + (d?.agencyName ? " · " + d.agencyName : "");
  $("iClose").onclick = deselect;
  if (detail && "error" in detail) $("stops").outerHTML = `<div class="note">Fahrtverlauf konnte nicht geladen werden.</div>`;
  else if (d) {
    const ol = $("stops");
    for (const s of [d.from, ...(d.intermediateStops || []), d.to]) {
      const tReal = t2ms(s.departure || s.arrival), tPlan = t2ms(s.scheduledDeparture || s.scheduledArrival);
      const li = document.createElement("li"); li.dataset.t = String(tReal);
      const late = Math.round((tReal - tPlan) / 60000);
      li.innerHTML = `<span class="dot"></span><span class="nm"></span><span class="tm"></span>`;
      li.querySelector(".nm")!.textContent = cleanName(s.name) + (s.cancelled ? " (entfällt)" : "");
      li.querySelector(".tm")!.innerHTML = late >= 1
        ? `<s>${hhmm(tPlan)}</s><span style="color:${delayColor(late)}">${hhmm(tReal)}</span>` : hhmm(tReal);
      ol.appendChild(li);
    }
  } else $("stops").outerHTML = `<div class="note">Lade Fahrtverlauf …</div>`;
  updateInfoLive(Date.now(), true);
}
function updateInfoLive(now: number, scroll = false) {
  const t = selected; if (!t || !document.getElementById("iDelay")) return;
  const v = vehicleNow(t, now);
  if (!v) { $("iDelay").textContent = "–"; $("iNext").textContent = "Fahrt beendet"; return; }
  const d = v.rt ? Math.round(Math.max(0, v.delay)) : null;
  $("iDelay").textContent = d == null ? "Plan" : d === 0 ? "pünktlich" : "+" + d + " min";
  $("iDelay").style.color = delayColor(d);
  $("iNext").textContent = cleanName(v.at && !v.moving ? v.at : v.next);
  $("iNextL").textContent = v.at && !v.moving ? "Steht an" : "Nächster Halt";
  let nextMarked = false;
  document.querySelectorAll<HTMLElement>("#stops li").forEach(li => {
    const past = +li.dataset.t! < now - 20000;
    li.classList.toggle("past", past);
    const isNext = !past && !nextMarked; li.classList.toggle("next", isNext);
    if (isNext) {
      nextMarked = true;
      if (scroll) { const ol = $("stops"); ol.scrollTop = Math.max(0, li.offsetTop - ol.offsetTop - ol.clientHeight / 2); }
    }
  });
}
document.addEventListener("keydown", e => { if (e.key === "Escape" && selected) deselect(); });

// ---------- my location ----------
let meWatch: number | null = null;
const setMe = (lng?: number, lat?: number, acc = 0) =>
  (map.getSource("me") as maplibregl.GeoJSONSource | undefined)?.setData({type: "FeatureCollection", features: lng == null ? [] : [
    {type: "Feature", geometry: {type: "Point", coordinates: [lng, lat!]}, properties: {kind: "acc", acc}},
    {type: "Feature", geometry: {type: "Point", coordinates: [lng, lat!]}, properties: {kind: "dot"}}]});
$("locate").onclick = () => {
  if (meWatch != null) {
    navigator.geolocation.clearWatch(meWatch); meWatch = null; setMe();
    $("locate").setAttribute("aria-pressed", "false"); return;
  }
  if (!navigator.geolocation) return;
  $("locate").setAttribute("aria-pressed", "true");
  let first = true;
  meWatch = navigator.geolocation.watchPosition(pos => {
    const {latitude: lat, longitude: lng, accuracy} = pos.coords;
    setMe(lng, lat, accuracy);
    if (first) { map.flyTo({center: [lng, lat], zoom: Math.max(map.getZoom(), 15), duration: 800}); first = false; }
  }, () => {
    $("locate").setAttribute("aria-pressed", "false"); meWatch = null;
    $("st").textContent = "Standort nicht verfügbar. Bitte Standortfreigabe für diese Seite erlauben.";
  }, {enableHighAccuracy: true, maximumAge: 10000});
};

// ---------- start ----------
buildPanel();
const netReady = fetch("network.json").then(r => r.json() as Promise<NetData>).then(net => { loadStatic(net); loadDyn(); });
const fontsReady = document.fonts ? document.fonts.load('700 12px "Barlow Condensed"').catch(() => null) : Promise.resolve();

map.on("load", async () => {
  await netReady;
  addLayers(map, staticGeoJSON(), stationsGeoJSON());
  syncMap(); dynShown = -1; stationsShown = -1; syncDyn();
  await fontsReady;
  vehicles = new VehicleLayer(map);
  (window as unknown as {ptl: Record<string, unknown>}).ptl.vehicles = vehicles;
  // start with the attribution collapsed on small screens
  if (matchMedia("(max-width:640px)").matches) document.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
  map.on("click", e => {
    const t = vehicles.pick(e.point.x, e.point.y, touch ? 14 : 6);
    if (t) select(t); else deselect();
  });
  map.on("mousemove", e => { map.getCanvas().style.cursor = vehicles.pick(e.point.x, e.point.y, 2) ? "pointer" : ""; });
  let mvTimer: number | undefined;
  map.on("moveend", () => { clearTimeout(mvTimer); mvTimer = window.setTimeout(load, 400); });
  load();
  setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
  setInterval(() => { if (!document.hidden) { refreshItems(); syncDyn(); } }, 1000);
  requestAnimationFrame(frame);
});
document.addEventListener("visibilitychange", () => { if (document.hidden) saveDyn(); else if (vehicles) load(); });
addEventListener("pagehide", () => saveDyn());
setInterval(() => saveDyn(), 30000);
