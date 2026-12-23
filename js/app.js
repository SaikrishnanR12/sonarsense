// The page: holds the plan, draws it, and offers one method per thing a visitor can do.
// The buttons and the agents call the same methods.
import {
  CHART, DEFAULT_PLAN, FIELDS, applyChanges, compareFrequencies, evaluate, findBest, round,
  simulate, summarise, waypoints,
} from "./planner.js";
import { PLACES, readConditions } from "./conditions.js";
import { ChartView } from "./chart.js";
import { drawFan, drawFrequencies } from "./figures.js";

const $ = (selector) => document.querySelector(selector);

export class App {
  /** The one page object, shared with site-actions.js and site.js. */
  static page = null;

  constructor() {
    this.plan = { ...DEFAULT_PLAN };
    this.version = 1;
    this.history = [];
    this.source = null;
    this.simulation = null;
    this.approval = null;
    this.listeners = new Set();
    this.loads = 0;
  }

  // ---- What the page and the agents can do -------------------------------------------

  /** Everything about the plan, as plain data. */
  getState() {
    const { simulation, approval } = this;
    return {
      version: this.version,
      plan: { ...this.plan },
      results: summarise(this.plan),
      water_source: this.source || "Typed in by hand, not measured",
      no_go_zones: CHART.zones.map((zone) => ({ ...zone })),
      launch_point: CHART.launch,
      chart: "Practice chart, 4000 m east by 3000 m south. Not a real place.",
      last_simulation: simulation && { ...simulation.report, for_current_plan: simulation.version === this.version },
      approval: approval && { ...approval.record, for_current_plan: approval.record.plan_version === this.version },
    };
  }

  /** Change any settings. Refuses bad values and then changes nothing. */
  updatePlan(changes) {
    if (!Object.keys(changes).length) {
      return { ok: false, reason: "Name at least one setting to change." };
    }
    const checked = applyChanges(this.plan, changes);
    if (!checked.ok) {
      return checked;
    }
    this.commit(checked.plan, this.touchesWater(changes) ? null : this.source);
    return { ok: true, version: this.version, changed: changes, results: summarise(this.plan) };
  }

  touchesWater(changes) {
    return ["temperature", "wind", "current", "waves"].some((field) => field in changes);
  }

  commit(plan, source) {
    this.history.push({ plan: this.plan, source: this.source });
    this.history = this.history.slice(-50);
    this.plan = plan;
    this.source = source;
    this.version += 1;
    this.render();
  }

  undo() {
    const last = this.history.pop();
    if (!last) {
      return { ok: false, reason: "There is nothing to undo." };
    }
    this.plan = last.plan;
    this.source = last.source;
    this.version += 1;
    this.render();
    return { ok: true, version: this.version, plan: { ...this.plan }, results: summarise(this.plan) };
  }

  /** Put today's sea at a real place into the plan. */
  async loadConditions(where) {
    this.loads += 1;
    const load = this.loads;
    const live = await readConditions(where);
    if (load !== this.loads) {
      return { ok: false, reason: "A newer request for live sea data replaced this one." };
    }
    if (!live.ok) {
      return live;
    }
    const checked = applyChanges(this.plan, live.changes);
    if (!checked.ok) {
      return checked;
    }
    this.commit(checked.plan, live.source);
    return { ok: true, version: this.version, loaded: live.changes, source: live.source, results: summarise(this.plan) };
  }

  /** Run the current plan with position drift. Anyone can run it again. */
  runSimulation() {
    const run = simulate(this.plan);
    if (!run.ok) {
      return run;
    }
    const report = {
      simulated: true,
      plan_version: this.version,
      coverage_percent: round(run.coverage * 100, 1),
      missed_area_m2: Math.round(run.missedArea),
      test_objects_found: run.found,
      test_objects_placed: run.objects.length,
      object_size_m: this.plan.objectSize,
    };
    this.simulation = { version: this.version, run, report };
    this.render();
    this.chart.playSimulation(run);
    return { ok: true, ...report };
  }

  /** Read-only: would approval be accepted now? */
  checkApproval({ approverName, expectedVersion }) {
    const name = String(approverName || "").trim();
    if (!name) {
      return { ok: false, field: "approverName", reason: "Give the name of the person approving the mission." };
    }
    if (expectedVersion !== this.version) {
      return { ok: false, field: "expectedVersion", reason: `The plan has changed since it was read. It is now version ${this.version}.` };
    }
    const failed = evaluate(this.plan).checks.filter((item) => item.status === "fail");
    if (failed.length) {
      return { ok: false, reason: `The plan fails ${failed.length === 1 ? "a check" : `${failed.length} checks`}: ${failed.map((item) => item.detail).join(" ")}` };
    }
    if (this.simulation?.version !== this.version) {
      return { ok: false, reason: "Run the simulation on this exact plan first." };
    }
    if (this.approval?.record.plan_version === this.version) {
      return { ok: false, reason: `This plan is already approved as ${this.approval.record.mission_id}.` };
    }
    return { ok: true, name };
  }

  /** Approve the plan. The record is final: a new plan needs a new approval. */
  approve(args) {
    const checked = this.checkApproval(args);
    if (!checked.ok) {
      return checked;
    }
    const record = {
      mission_id: `SS-${Date.now().toString(36).toUpperCase()}`,
      approved_by: checked.name,
      approved_at: new Date().toISOString(),
      plan_version: this.version,
      simulated_coverage_percent: this.simulation.report.coverage_percent,
    };
    this.approval = {
      record,
      file: {
        ...record,
        note: "Practice mission from SonarSense. Simulated. Not for real navigation.",
        plan: { ...this.plan },
        water_source: this.source || "Typed in by hand",
        results: summarise(this.plan),
        waypoints: waypoints(this.plan),
      },
    };
    this.render();
    return { ok: true, ...record, waypoints: this.approval.file.waypoints.length };
  }

  // ---- Page wiring -------------------------------------------------------------------

  start() {
    this.chart = new ChartView($("#chart"), $("#coverage"), (changes) => this.say(this.updatePlan(changes)));
    this.buildForm();
    const place = $("#place");
    for (const [id, { name }] of Object.entries(PLACES)) {
      place.add(new Option(name, id));
    }
    $("#load-water").addEventListener("click", async () => {
      this.say({ ok: true }, "Reading live sea data…");
      this.say(await this.loadConditions({ place: place.value }), `Live sea data for ${PLACES[place.value].name} is in the plan.`);
    });
    $("#undo").addEventListener("click", () => this.say(this.undo(), "Last change undone."));
    $("#simulate").addEventListener("click", () => this.say(this.runSimulation(), ""));
    $("#find-best").addEventListener("click", () => this.useBest($("#goal").value));
    $("#tour").addEventListener("click", () => this.tour());
    $("#approve-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const args = { approverName: $("#approver").value, expectedVersion: this.version };
      const checked = this.checkApproval(args);
      if (!checked.ok) {
        this.say(checked);
      } else if (window.confirm(`Approve this mission as ${checked.name}? An approval cannot be undone.`)) {
        this.say(this.approve(args), "Mission approved.");
      }
    });
    $("#download").addEventListener("click", () => this.download());
    this.render();
  }

  /** Apply the best plan for a goal, as the button does. */
  useBest(goal) {
    const found = findBest(this.plan, goal);
    const [best] = found.options;
    if (!best) {
      const names = found.blocked_by.map((id) => evaluate(this.plan).checks.find((item) => item.id === id)?.label || id);
      return this.say({ ok: false, reason: `No plan passes every check. ${names.length ? `Always failing: ${names.join(", ")}.` : "Try a smaller area or a larger object."}` });
    }
    const result = this.updatePlan(best.settings);
    return this.say(result, `Best of ${found.plans_tried} plans: ${best.settings.frequency} kHz, ${best.settings.altitude} m up, ${best.settings.speed} m/s.`);
  }

  /** Show the whole flow with no AI and no key, through the same functions agents use. */
  async tour() {
    const button = $("#tour");
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    button.disabled = true;
    try {
      $("#planner").scrollIntoView({ behavior: "smooth", block: "start" });
      this.say({ ok: true }, "1 of 3. Reading the sea off Chennai right now…");
      const live = await this.loadConditions({ place: "chennai" });
      this.say({ ok: true }, live.ok ? `1 of 3. The sea off Chennai is ${live.loaded.temperature} °C with ${live.loaded.waves} m waves.` : `1 of 3. ${live.reason}`);
      await pause(3200);
      this.useBest("fastest");
      $("#status").textContent = `2 of 3. ${$("#status").textContent}`;
      await pause(3600);
      const run = this.runSimulation();
      this.say(run, run.ok ? `3 of 3. Simulated: ${run.coverage_percent}% covered, ${run.test_objects_found} of ${run.test_objects_placed} test objects found.` : "");
    } finally {
      button.disabled = false;
    }
  }

  say(result, text = "Plan updated.") {
    const status = $("#status");
    status.textContent = result.ok ? text : result.reason;
    status.classList.toggle("is-refused", !result.ok);
    return result;
  }

  buildForm() {
    for (const input of document.querySelectorAll("[data-field]")) {
      const rule = FIELDS[input.dataset.field];
      input.min = rule.min;
      input.max = rule.max;
      input.addEventListener("change", () => {
        const result = this.say(this.updatePlan({ [input.dataset.field]: input.valueAsNumber }));
        if (!result.ok) {
          input.value = this.plan[input.dataset.field];
        }
      });
    }
  }

  download() {
    const { file } = this.approval;
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: `${file.mission_id}.json` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  render() {
    const result = evaluate(this.plan);
    const { sonar, route } = result;
    for (const input of document.querySelectorAll("[data-field]")) {
      if (document.activeElement !== input || !input.matches(":invalid")) {
        input.value = this.plan[input.dataset.field];
      }
    }
    const show = (id, text) => { $(id).textContent = text; };
    show("#out-strip", sonar.usable ? `${round(sonar.swath, 0)} m` : "none");
    show("#out-time", route && Number.isFinite(result.time) ? `${round(result.time / 3600, 1)} h` : "–");
    show("#out-distance", route ? `${round(route.distance / 1000, 1)} km` : "–");
    show("#out-battery", route && Number.isFinite(result.batteryShare) ? `${round(result.batteryShare * 100, 0)}%` : "–");
    show("#out-sound", `${round(sonar.soundSpeed, 0)} m/s`);
    const failed = result.checks.filter((item) => item.status === "fail").length;
    show("#verdict", result.ready ? "Ready to simulate" : `${failed} ${failed === 1 ? "check fails" : "checks fail"}`);
    $("#verdict").dataset.status = result.ready ? "pass" : "fail";
    $("#checks").replaceChildren(...result.checks.map((item) => {
      const row = document.createElement("li");
      row.dataset.status = item.status;
      const mark = document.createElement("span");
      mark.className = "mark";
      mark.textContent = { pass: "OK", warn: "Care", fail: "Stop" }[item.status];
      const label = document.createElement("strong");
      label.textContent = item.label;
      const detail = document.createElement("span");
      detail.className = "detail";
      detail.textContent = item.detail;
      row.append(mark, label, detail);
      return row;
    }));
    show("#water-source", this.source
      ? `${this.source.place}, ${this.source.time_utc.replace("T", " ")} UTC, from Open-Meteo. Surface temperature; deep water is usually colder.`
      : "Typed in by hand.");
    const current = this.simulation?.version === this.version ? this.simulation : null;
    show("#sim-result", current
      ? `Simulated: ${current.report.coverage_percent}% covered, ${current.report.test_objects_found} of ${current.report.test_objects_placed} test objects found.`
      : this.simulation ? "The plan changed. Simulate it again." : "Not simulated yet.");
    const approved = this.approval?.record;
    show("#approval", approved
      ? `${approved.mission_id} approved by ${approved.approved_by}${approved.plan_version === this.version ? "." : ", for an earlier plan."}`
      : "A plan needs passing checks and a simulation before anyone can approve it.");
    $("#download").hidden = !approved;
    $("#undo").disabled = !this.history.length;
    this.chart.draw(this.plan, result, current?.run || null);
    drawFan($("#fan"), this.plan, sonar);
    drawFrequencies($("#frequencies"), this.plan, compareFrequencies(this.plan));
    for (const listener of this.listeners) {
      listener(this.plan, result);
    }
  }
}

if (typeof window !== "undefined" && document.querySelector("#chart")) {
  App.page = new App();
  App.page.start();
  // The 3D view is an extra. The planner works without it.
  import("./hero.js").then(({ startHero }) => startHero($("#hero-view"), App.page)).catch((error) => {
    console.warn("The 3D view could not start", error);
  });
}
