// MapLibre layers: line network, stations, selected route, own position.
import type {Map as MLMap, ExpressionSpecification, FilterSpecification, LayerSpecification} from "maplibre-gl";
import type {FeatureCollection} from "geojson";
import {ModeKey} from "./config";

const EMPTY: FeatureCollection = {type: "FeatureCollection", features: []};
const BEFORE = "highway_name_other"; // keep street and place names above the network

/** line width by zoom, times a per-feature multiplier */
const widthExpr = (mult: unknown): ExpressionSpecification => {
  const f = ["match", ["get", "m"], "R", 0.9, "T", 0.75, "B", 0.5, 1];
  return ["interpolate", ["linear"], ["zoom"],
    9, ["*", 1.0, f, mult], 11, ["*", 1.6, f, mult], 13, ["*", 2.6, f, mult], 15, ["*", 3.4, f, mult], 17, ["*", 4.6, f, mult]] as unknown as ExpressionSpecification;
};
const opacityExpr = ["interpolate", ["linear"], ["zoom"],
  11, ["match", ["get", "m"], "T", 0.45, "B", 0.5, 0.85],
  12.5, ["match", ["get", "m"], "B", 0.5, 0.85]] as ExpressionSpecification;

export function addLayers(map: MLMap, staticNet: FeatureCollection, stations: FeatureCollection) {
  const before = map.getLayer(BEFORE) ? BEFORE : undefined;
  map.addSource("net", {type: "geojson", data: staticNet});
  map.addSource("dyn", {type: "geojson", data: EMPTY});
  map.addSource("stations", {type: "geojson", data: stations});
  map.addSource("route", {type: "geojson", data: EMPTY});
  map.addSource("me", {type: "geojson", data: EMPTY});

  map.addLayer({id: "route", type: "line", source: "route", layout: {"line-cap": "round", "line-join": "round"},
    paint: {"line-color": ["get", "c"], "line-width": ["interpolate", ["linear"], ["zoom"], 10, 4, 15, 9], "line-opacity": ["match", ["get", "part"], "past", 0.18, 0.5]}}, before);
  for (const id of ["net", "dyn"]) {
    map.addLayer({id: id + "-lines", type: "line", source: id, layout: {"line-cap": "butt", "line-join": "round"},
      paint: {"line-color": ["get", "c"], "line-width": widthExpr(1), "line-offset": widthExpr(["get", "k"]), "line-opacity": opacityExpr}}, before);
  }
  const circle = (r0: number, r1: number) => ({
    "circle-color": "#f2f5f8", "circle-stroke-color": "#10151b",
    "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, r0, 16, r1] as ExpressionSpecification,
    "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 11, 1, 15, 1.8] as ExpressionSpecification,
  });
  map.addLayer({id: "st-bus", type: "circle", source: "stations", minzoom: 15, paint: circle(2, 2.6)});
  map.addLayer({id: "st-tram", type: "circle", source: "stations", minzoom: 13, paint: circle(2.2, 3)});
  map.addLayer({id: "st-rail", type: "circle", source: "stations", minzoom: 10.5,
    paint: {...circle(2.6, 5), "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, ["case", ["get", "big"], 3.6, 2.6], 15, 5]}});
  const label = (minzoom: number, color: string, size: number) => ({
    type: "symbol" as const, source: "stations", minzoom,
    layout: {"text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": size,
      "text-anchor": "left" as const, "text-offset": [0.7, 0] as [number, number], "text-optional": true,
      "symbol-sort-key": ["-", 0, ["get", "rank"]] as ExpressionSpecification, "text-max-width": 12},
    paint: {"text-color": color, "text-halo-color": "#10151b", "text-halo-width": 1.6},
  });
  map.addLayer({id: "lb-bus", ...label(16, "#a3b0bd", 11)} as unknown as LayerSpecification);
  map.addLayer({id: "lb-tram", ...label(15, "#a3b0bd", 11.5)} as unknown as LayerSpecification);
  map.addLayer({id: "lb-rail", ...label(13, "#dbe3ea", 12)} as unknown as LayerSpecification);
  map.addLayer({id: "me-acc", type: "circle", source: "me", filter: ["==", ["get", "kind"], "acc"],
    paint: {"circle-color": "#5ec8ff", "circle-opacity": 0.08, "circle-stroke-color": "#5ec8ff", "circle-stroke-width": 1,
      "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 10, ["/", ["get", "acc"], 98.3], 20, ["/", ["get", "acc"], 0.096]]}}); // m per px at ~50°N
  map.addLayer({id: "me-dot", type: "circle", source: "me", filter: ["==", ["get", "kind"], "dot"],
    paint: {"circle-color": "#2f8fff", "circle-radius": 7, "circle-stroke-color": "#fff", "circle-stroke-width": 2.5}});
}

/** apply mode and layer toggles */
export function syncFilters(map: MLMap, active: ModeKey[], show: {net: boolean; stations: boolean; labels: boolean}) {
  const lineF = ["in", ["get", "m"], ["literal", active]] as FilterSpecification;
  for (const id of ["net-lines", "dyn-lines"]) {
    map.setFilter(id, lineF);
    map.setLayoutProperty(id, "visibility", show.net ? "visible" : "none");
  }
  const anyMode = (keys: string[]) => ["any", ...keys.filter(k => active.includes(k as ModeKey)).map(c => ["in", c, ["get", "modes"]])];
  const f = {
    rail: ["all", ["==", ["get", "kind"], "rail"], anyMode(["S", "U", "R"])],
    tram: ["all", ["==", ["get", "kind"], "tram"], anyMode(["T"])],
    bus: ["all", ["==", ["get", "kind"], "bus"], anyMode(["B"])],
  } as unknown as Record<string, FilterSpecification>;
  for (const k of ["rail", "tram", "bus"]) {
    map.setFilter("st-" + k, f[k]); map.setFilter("lb-" + k, f[k]);
    map.setLayoutProperty("st-" + k, "visibility", show.stations ? "visible" : "none");
    map.setLayoutProperty("lb-" + k, "visibility", show.stations && show.labels ? "visible" : "none");
  }
}
