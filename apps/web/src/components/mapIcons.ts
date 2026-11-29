import L from "leaflet";
import type { Landmark, Scenario } from "@pata/core";

export const INDIA_CENTRE: [number, number] = [22.5, 79];
export const OSM_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

export function landmarkLabel(lm: Landmark, scenario: Scenario): string {
  const native = lm.name[scenario.lang];
  return native && native !== lm.name.en ? `${lm.name.en} · ${native}` : lm.name.en;
}

export function landmarkIcon(lm: Landmark, scenario: Scenario, state: "normal" | "candidate" | "greyed"): L.DivIcon {
  const cls = ["lm-icon", `lm-${state}`, lm.kind === "residence" ? "lm-residence" : ""].join(" ");
  return L.divIcon({
    className: cls,
    iconSize: [0, 0],
    html: `<div class="lm-wrap" data-testid="landmark-${esc(lm.id)}" data-state="${state}"><span class="lm-dot"></span><span class="lm-label">${esc(
      landmarkLabel(lm, scenario),
    )}</span></div>`,
  });
}

export function pinIcon(variant: "blue" | "green" | "amb" | "gps", testId: string): L.DivIcon {
  return L.divIcon({
    className: `pin-icon pin-${variant}`,
    iconSize: [28, 28],
    iconAnchor: [14, 34],
    tooltipAnchor: [0, -30],
    html: `<div class="pin" data-testid="${esc(testId)}"></div>`,
  });
}

export function dotIcon(color: string, testId: string): L.DivIcon {
  return L.divIcon({
    className: "",
    iconSize: [18, 18],
    iconAnchor: [9, 9],
    tooltipAnchor: [0, -10],
    html: `<div data-testid="${esc(testId)}" style="width:18px;height:18px;border-radius:9999px;background:${color};border:3px solid #E6EDF7;box-shadow:0 0 0 4px ${color}55"></div>`,
  });
}
