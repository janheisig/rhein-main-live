// Vehicle rendering with deck.gl on top of MapLibre.
import {MapboxOverlay} from "@deck.gl/mapbox";
import {IconLayer, ScatterplotLayer, TextLayer} from "@deck.gl/layers";
import type {Map as MLMap} from "maplibre-gl";
import {delayColor, rgb, textOn} from "./config";
import type {Trip, VehicleState} from "./trips";

export interface Item {
  t: Trip; v: VehicleState; pos: [number, number];
  fill: string; txt: string; w: number; h: number; sel: boolean; ang: number; badge: string;
}

const FONT = '"Barlow Condensed", "Arial Narrow", sans-serif';
const ARROW = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M12 2 L21 20 L12 15 L3 20 Z" fill="#fff"/></svg>');
const DARK: [number, number, number, number] = [11, 15, 20, 255];
const WHITE: [number, number, number, number] = [255, 255, 255, 255];
const PLAN: [number, number, number, number] = [232, 237, 242, 200];
const ORDER: Record<string, number> = {B: 0, T: 1, R: 2, U: 3, S: 4};

export class VehicleLayer {
  overlay: MapboxOverlay;
  items: Item[] = [];
  private styleV = 0;
  private tick = 0;
  constructor(private map: MLMap) {
    this.overlay = new MapboxOverlay({interleaved: true, layers: []});
    map.addControl(this.overlay);
  }

  /** rebuild the item list (who is visible, colours, labels); called a few times per second */
  setItems(list: {t: Trip; v: VehicleState}[], colorBy: "line" | "delay", selectedId: string | null) {
    list.sort((a, b) => ORDER[a.t.mode.key] - ORDER[b.t.mode.key] || (+(a.t.id === selectedId) - +(b.t.id === selectedId)));
    this.items = list.map(({t, v}) => {
      const sel = t.id === selectedId;
      const fill = colorBy === "delay" ? delayColor(v.rt ? Math.max(0, v.delay) : null) : t.color;
      const h = sel ? 20 : 16, w = Math.max(h, t.line.length * (sel ? 7.6 : 6.6) + 10);
      const badge = v.rt && v.delay >= 1 && colorBy === "line" ? "+" + Math.round(v.delay) : "";
      return {t, v, pos: [v.lng, v.lat], fill, txt: t.line, w, h, sel, ang: 0, badge};
    });
    this.styleV++;
  }

  /** move every item to its current position; called every animation frame */
  frame(now: number, at: (t: Trip, now: number) => VehicleState | null) {
    const bearing = this.map.getBearing();
    for (const it of this.items) {
      const v = at(it.t, now);
      if (v) { it.v = v; it.pos = [v.lng, v.lat]; }
      it.ang = it.v.brg == null ? NaN : it.v.brg - bearing;
    }
    this.tick++;
    this.render();
  }

  private render() {
    const compact = this.map.getZoom() < 12.5, tick = this.tick, sv = this.styleV, items = this.items;
    const layers = [];
    if (compact) {
      layers.push(new ScatterplotLayer<Item>({
        id: "veh-dots", data: items, pickable: true, radiusUnits: "pixels", lineWidthUnits: "pixels", stroked: true,
        getPosition: d => d.pos, getRadius: d => d.sel ? 6 : 4, getFillColor: d => rgb(d.fill),
        getLineColor: d => d.badge && d.v.delay >= 3 ? rgb(delayColor(d.v.delay)) : DARK, getLineWidth: 1.5,
        updateTriggers: {getPosition: tick, getRadius: sv, getFillColor: sv, getLineColor: sv},
      }));
    } else {
      const withArrow = items.filter(d => !Number.isNaN(d.ang));
      layers.push(new IconLayer<Item>({
        id: "veh-arrows", data: withArrow, sizeUnits: "pixels", getSize: 10, billboard: true,
        getIcon: () => ({url: ARROW, id: "arrow", width: 24, height: 24, mask: true}),
        getPosition: d => d.pos, getColor: d => rgb(d.fill), getAngle: d => -d.ang,
        getPixelOffset: d => {
          const a = d.ang * Math.PI / 180;
          return [Math.sin(a) * (d.w / 2 + 4), -Math.cos(a) * (d.h / 2 + 4)];
        },
        updateTriggers: {getPosition: tick, getAngle: tick, getPixelOffset: tick, getColor: sv},
      }));
      for (const round of [false, true]) {
        const data = items.filter(d => (d.t.mode.key === "S" || d.t.mode.key === "B") === round);
        layers.push(new TextLayer<Item>({
          id: round ? "veh-round" : "veh-square", data, pickable: true,
          fontFamily: FONT, fontWeight: 700, characterSet: "auto", sizeUnits: "pixels",
          getText: d => d.txt, getSize: d => d.sel ? 14 : 12, getPosition: d => d.pos,
          getColor: d => rgb(textOn(d.fill)), background: true, backgroundPadding: [5, 2],
          backgroundBorderRadius: round ? 8 : 3.5,
          getBackgroundColor: d => rgb(d.fill), getBorderColor: d => d.sel ? WHITE : d.v.rt ? DARK : PLAN,
          getBorderWidth: d => d.sel ? 2.5 : d.v.rt ? 1.25 : 1.5,
          updateTriggers: {getPosition: tick, getText: sv, getSize: sv, getColor: sv, getBackgroundColor: sv, getBorderColor: sv, getBorderWidth: sv},
        }));
      }
      const badged = items.filter(d => d.badge);
      layers.push(new TextLayer<Item>({
        id: "veh-badges", data: badged, fontFamily: FONT, fontWeight: 700, sizeUnits: "pixels", getSize: 11,
        getText: d => d.badge, getPosition: d => d.pos,
        getPixelOffset: d => [d.w / 2 + 6, -d.h / 2 - 2],
        getColor: d => d.v.delay < 3 ? [17, 17, 17, 255] : WHITE,
        background: true, backgroundPadding: [3, 1], backgroundBorderRadius: 6,
        getBackgroundColor: d => rgb(delayColor(d.v.delay)),
        updateTriggers: {getPosition: tick, getText: sv, getPixelOffset: sv, getColor: sv, getBackgroundColor: sv},
      }));
    }
    this.overlay.setProps({layers});
  }

  pick(x: number, y: number, radius: number): Trip | null {
    const info = this.overlay.pickObject({x, y, radius});
    return info && info.object ? (info.object as Item).t : null;
  }
}
