// Two small figures: the sonar fan seen from ahead, and strip width against frequency.
import { round } from "./planner.js";

const NS = "http://www.w3.org/2000/svg";

function add(parent, name, attributes, text = "") {
  const element = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, value);
  }
  element.textContent = text;
  parent.append(element);
  return element;
}

/** Draw the vehicle, its height and the strip of seabed the sonar can use. */
export function drawFan(svg, plan, sonar) {
  svg.replaceChildren();
  svg.setAttribute("viewBox", "0 0 640 300");
  const seabed = 250;
  // Fit the whole fan at one scale, so angles look right.
  const scale = Math.min(520 / Math.max(sonar.swath, plan.altitude * 2), 180 / plan.altitude);
  const top = seabed - plan.altitude * scale;
  const half = (sonar.swath / 2) * scale;
  add(svg, "rect", { x: 0, y: 0, width: 640, height: seabed, class: "fig-water" });
  add(svg, "rect", { x: 0, y: seabed, width: 640, height: 50, class: "fig-seabed" });
  if (sonar.usable) {
    add(svg, "path", { d: `M320 ${top}L${320 - half} ${seabed}H${320 + half}Z`, class: "fig-fan" });
    add(svg, "line", { x1: 320 - half, y1: seabed, x2: 320 + half, y2: seabed, class: "fig-strip" });
    add(svg, "text", { x: 320, y: seabed + 32, class: "fig-value", "text-anchor": "middle" }, `${round(sonar.swath, 0)} m strip, ${round(sonar.spotSize, 2)} m spot at the edge`);
  } else {
    add(svg, "text", { x: 320, y: seabed + 32, class: "fig-value", "text-anchor": "middle" }, "No usable strip");
  }
  add(svg, "ellipse", { cx: 320, cy: top, rx: 15, ry: 10, class: "fig-auv" });
  add(svg, "text", { x: 345, y: Math.max(top + 5, 18), class: "fig-label" }, `${plan.altitude} m up`);
}

/** Draw strip width for each frequency, and mark the one in use. */
export function drawFrequencies(svg, plan, rows) {
  svg.replaceChildren();
  svg.setAttribute("viewBox", "0 0 640 300");
  const left = 56;
  const base = 240;
  const most = Math.max(...rows.map((row) => row.strip_width_m), 1);
  const step = [5, 10, 20, 50, 100, 200, 500].find((size) => most / size <= 4) || 1000;
  const top = Math.ceil(most / step) * step;
  const y = (value) => base - (value / top) * 200;
  for (let value = 0; value <= top; value += step) {
    add(svg, "line", { x1: left, x2: 630, y1: y(value), y2: y(value), class: value ? "fig-grid" : "fig-axis" });
    add(svg, "text", { x: left - 8, y: y(value) + 5, class: "fig-label", "text-anchor": "end" }, String(value));
  }
  const slot = (630 - left) / rows.length;
  rows.forEach((row, index) => {
    const x = left + slot * index + slot / 2;
    const bar = add(svg, "rect", {
      x: x - 17, width: 34, y: y(row.strip_width_m), height: Math.max(base - y(row.strip_width_m), 0), rx: 3,
      class: row.frequency_khz === plan.frequency ? "fig-bar is-current" : "fig-bar",
    });
    add(bar, "title", {}, `${row.frequency_khz} kHz: ${row.strip_width_m} m strip, limited by ${row.strip_limited_by}`);
    if (!row.usable) {
      add(svg, "text", { x, y: base - 8, class: "fig-label", "text-anchor": "middle" }, "none");
    }
    add(svg, "text", { x, y: base + 22, class: "fig-label", "text-anchor": "middle" }, String(row.frequency_khz));
  });
  add(svg, "text", { x: (left + 630) / 2, y: 288, class: "fig-label", "text-anchor": "middle" }, "Sonar frequency (kHz)");
}
