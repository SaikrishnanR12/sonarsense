// The survey chart: an SVG map with the area, survey lines and no-go zones, over a canvas
// that shows simulated coverage. The area can be dragged and resized.
import { CHART, coast } from "./planner.js";

const NS = "http://www.w3.org/2000/svg";

function node(name, attributes = {}, text = "") {
  const element = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, value);
  }
  element.textContent = text;
  return element;
}

export class ChartView {
  constructor(svg, canvas, onChange) {
    this.svg = svg;
    this.canvas = canvas;
    this.onChange = onChange;
    canvas.width = CHART.width / 2;
    canvas.height = CHART.height / 2;
    svg.setAttribute("viewBox", `0 0 ${CHART.width} ${CHART.height}`);
    svg.append(this.background());
    this.live = node("g");
    svg.append(this.live);
    svg.addEventListener("keydown", (event) => this.nudge(event));
    svg.addEventListener("pointerdown", (event) => this.grab(event));
    svg.addEventListener("pointermove", (event) => this.move(event));
    svg.addEventListener("pointerup", () => this.drop());
    svg.addEventListener("pointercancel", () => { this.drag = null; this.redraw(); });
  }

  background() {
    const group = node("g");
    for (let x = 500; x < CHART.width; x += 500) {
      group.append(node("line", { x1: x, y1: 0, x2: x, y2: CHART.height, class: "grid" }));
      group.append(node("text", { x: x + 14, y: CHART.height - 22, class: "grid-label" }, `${x} m`));
    }
    for (let y = 500; y < CHART.height; y += 500) {
      group.append(node("line", { x1: 0, y1: y, x2: CHART.width, y2: y, class: "grid" }));
    }
    group.append(node("path", { class: "land", d: `M0 0${Array.from({ length: 101 }, (_, i) => `L${coast(i * 30).toFixed(0)} ${i * 30}`).join("")}L0 3000Z` }));
    group.append(node("text", { x: 60, y: 1240, class: "land-label" }, "Land"));
    for (const zone of CHART.zones) {
      const shape = zone.kind === "circle"
        ? node("circle", { cx: zone.x, cy: zone.y, r: zone.r, class: "zone" })
        : node("rect", { x: zone.x, y: zone.y, width: zone.width, height: zone.height, class: "zone" });
      const middle = zone.kind === "circle" ? { x: zone.x, y: zone.y } : { x: zone.x + zone.width / 2, y: zone.y + zone.height / 2 };
      group.append(shape, node("text", { ...middle, class: "zone-label" }, zone.name));
      group.append(node("text", { x: middle.x, y: middle.y + 85, class: "zone-note" }, "no survey"));
    }
    group.append(node("circle", { cx: CHART.launch.x, cy: CHART.launch.y, r: 32, class: "launch" }));
    group.append(node("text", { x: CHART.launch.x + 55, y: CHART.launch.y + 100, class: "launch-label" }, "Launch"));
    return group;
  }

  draw(plan, result, run) {
    this.plan = plan;
    this.result = result;
    cancelAnimationFrame(this.frame);
    this.live.replaceChildren();
    const box = this.box(plan);
    const { route } = result;
    if (route) {
      for (const [from, to] of route.transits) {
        this.live.append(node("line", { x1: from.x, y1: from.y, x2: to.x, y2: to.y, class: "transit" }));
      }
      // Very dense plans would be a solid block, so draw at most 160 of their lines.
      const step = Math.ceil(route.lines.length / 160);
      const path = route.lines.filter((_, index) => index % step === 0)
        .map(({ from, to }, index) => `${index ? "L" : "M"}${from.x} ${from.y}L${to.x} ${to.y}`).join("");
      this.live.append(node("path", { d: path, class: "track" }));
    }
    this.live.append(node("rect", { ...box, class: result.ready ? "area" : "area is-stopped", "data-grab": "move" }));
    this.live.append(node("rect", { x: box.x + box.width - 55, y: box.y + box.height - 55, width: 110, height: 110, class: "handle", "data-grab": "size" }));
    this.live.append(node("text", { x: box.x, y: box.y - 28, class: "area-label" }, `${Math.round(plan.areaWidth)} m × ${Math.round(plan.areaHeight)} m`));
    this.paint(run, 1);
  }

  redraw() {
    this.draw(this.plan, this.result, null);
  }

  box(plan) {
    return { x: plan.centerX - plan.areaWidth / 2, y: plan.centerY - plan.areaHeight / 2, width: plan.areaWidth, height: plan.areaHeight };
  }

  /** Show the simulated coverage line by line. */
  playSimulation(run) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const start = performance.now();
    const frame = (now) => {
      const share = Math.min((now - start) / 2600, 1);
      this.paint(run, share);
      if (share < 1) {
        this.frame = requestAnimationFrame(frame);
      }
    };
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(frame);
  }

  paint(run, share) {
    const context = this.canvas.getContext("2d");
    context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.live.querySelectorAll(".object, .object-label").forEach((item) => item.remove());
    if (!run) {
      return;
    }
    const { columns, rows, seen, alongX } = run.grid;
    const box = this.box(this.plan);
    const scale = 0.5;
    const shown = Math.ceil(rows * share);
    const along = (alongX ? box.width : box.height) * scale / columns;
    const across = (alongX ? box.height : box.width) * scale / rows;
    for (let row = 0; row < shown; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        context.fillStyle = seen[row * columns + column] ? "rgba(11, 79, 138, 0.34)" : "#d9480f";
        const a = column * along;
        const b = row * across;
        if (alongX) {
          context.fillRect(box.x * scale + a, box.y * scale + b, along + 0.6, across + 0.6);
        } else {
          context.fillRect(box.x * scale + b, box.y * scale + a, across + 0.6, along + 0.6);
        }
      }
    }
    if (share < 1) {
      return;
    }
    for (const item of run.objects) {
      const x = this.plan.centerX + (alongX ? item.along : item.across);
      const y = this.plan.centerY + (alongX ? item.across : item.along);
      this.live.append(node("path", {
        class: item.found ? "object" : "object is-missed",
        d: item.found ? `M${x} ${y - 34}L${x + 34} ${y}L${x} ${y + 34}L${x - 34} ${y}Z` : `M${x - 30} ${y - 30}L${x + 30} ${y + 30}M${x + 30} ${y - 30}L${x - 30} ${y + 30}`,
      }));
    }
  }

  point(event) {
    const matrix = this.svg.getScreenCTM().inverse();
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix);
  }

  grab(event) {
    const kind = event.target.dataset?.grab;
    if (!kind) {
      return;
    }
    event.preventDefault();
    this.svg.setPointerCapture(event.pointerId);
    this.drag = { kind, start: this.point(event), box: this.box(this.plan) };
  }

  move(event) {
    if (!this.drag) {
      return;
    }
    const { kind, start, box } = this.drag;
    const now = this.point(event);
    const snap = (value) => Math.round(value / 10) * 10;
    const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
    const next = { ...box };
    if (kind === "move") {
      next.x = clamp(snap(box.x + now.x - start.x), 0, CHART.width - box.width);
      next.y = clamp(snap(box.y + now.y - start.y), 0, CHART.height - box.height);
    } else {
      next.width = clamp(snap(box.width + now.x - start.x), 100, Math.min(3500, CHART.width - box.x));
      next.height = clamp(snap(box.height + now.y - start.y), 100, Math.min(2800, CHART.height - box.y));
    }
    this.drag.next = next;
    const area = this.live.querySelector(".area");
    for (const [key, value] of Object.entries(next)) {
      area.setAttribute(key, value);
    }
    const handle = this.live.querySelector(".handle");
    handle.setAttribute("x", next.x + next.width - 55);
    handle.setAttribute("y", next.y + next.height - 55);
  }

  /** Arrow keys move the area. With Shift they resize it. */
  nudge(event) {
    const [dx, dy] = { ArrowLeft: [-50, 0], ArrowRight: [50, 0], ArrowUp: [0, -50], ArrowDown: [0, 50] }[event.key] || [];
    if (dx === undefined) {
      return;
    }
    event.preventDefault();
    const { centerX, centerY, areaWidth, areaHeight } = this.plan;
    this.onChange(event.shiftKey
      ? { areaWidth: areaWidth + dx, areaHeight: areaHeight + dy, centerX: centerX + dx / 2, centerY: centerY + dy / 2 }
      : { centerX: centerX + dx, centerY: centerY + dy });
  }

  drop() {
    const next = this.drag?.next;
    this.drag = null;
    if (next) {
      this.onChange({ centerX: next.x + next.width / 2, centerY: next.y + next.height / 2, areaWidth: next.width, areaHeight: next.height });
    }
  }
}
