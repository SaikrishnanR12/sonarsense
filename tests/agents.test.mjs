import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { App } from "../js/app.js";
import { SharedReads } from "../js/shared-reads.js";
import { registerActions as registerPage } from "../site-actions.js";
import { registerActions as registerBridge } from "../bridge/bridge-actions.js";
import { checkSchema } from "../runtime/actions.js";
import { AssistantMount } from "../site.js";

const read = async (name) => JSON.parse(await readFile(new URL(`../${name}`, import.meta.url), "utf8"));

function collect(register) {
  const all = {};
  register({ register: (definition) => { all[definition.name] = definition; } });
  return all;
}

function openPage() {
  const page = new App();
  page.render = () => {};
  page.chart = { playSimulation() {} };
  App.page = page;
  return page;
}

test("the manifest, the network and the page offer the same actions", async () => {
  const manifest = await read("agent-manifest.json");
  const network = await read("sonarsense.network.json");
  const actions = collect(registerPage);
  assert.deepEqual(Object.keys(actions).sort(), [...manifest.actions.agentTools].sort());
  const listed = new Set(network.tools.flatMap((agent) => (agent.instructions ? agent.tools : [])).filter((tool) => tool.startsWith("website_")));
  assert.deepEqual([...listed].sort(), manifest.actions.agentTools.map((name) => `website_${name}`).sort());
  Object.values(actions).forEach((action) => checkSchema(action.inputSchema));
});

test("only the safety officer can approve, and only approval is irreversible", async () => {
  const network = await read("sonarsense.network.json");
  const holders = network.tools.filter((agent) => agent.tools?.includes("website_approve_mission")).map((agent) => agent.name);
  assert.deepEqual(holders, ["safety_officer"]);
  const irreversible = Object.values(collect(registerPage)).filter((action) => action.effect === "irreversible").map((action) => action.name);
  assert.deepEqual(irreversible, ["approve_mission"]);
});

test("other sites get reads only", () => {
  const shared = Object.values(collect(registerBridge));
  assert.deepEqual(shared.map((action) => action.name).sort(), ["compare_sonar_frequencies", "find_best_survey_plans"]);
  assert.ok(shared.every((action) => action.effect === "read"));
});

test("reads never change the plan", () => {
  const page = openPage();
  const before = JSON.stringify(page.plan);
  const actions = collect(registerPage);
  assert.equal(actions.compare_sonar_frequencies.execute({ waterDepth: 20, objectSize: 5 }).ok, true);
  assert.equal(actions.find_best_survey_plans.execute({ goal: "fastest", waterDepth: 12 }).ok, true);
  actions.get_plan.execute({});
  assert.equal(JSON.stringify(page.plan), before);
  assert.equal(page.version, 1);
});

test("a shared read refuses an impossible request", () => {
  const { execute } = SharedReads.compareDefinition(SharedReads.typical);
  assert.equal(execute({ waterDepth: 20, altitude: 30 }).ok, false);
});

test("approval needs a name, the current version, passing checks and a simulation", () => {
  const page = openPage();
  const ask = (approverName = "Asha") => page.checkApproval({ approverName, expectedVersion: page.version });
  assert.match(ask().reason, /simulation/);
  page.runSimulation();
  assert.match(ask(" ").reason, /name/);
  assert.equal(ask().ok, true);
  page.updatePlan({ waves: 4 });
  assert.match(ask().reason, /fails a check/);
  page.undo();
  assert.match(ask().reason, /simulation/);
  page.runSimulation();
  assert.match(page.checkApproval({ approverName: "Asha", expectedVersion: page.version - 1 }).reason, /changed/);
  const done = page.approve({ approverName: "Asha", expectedVersion: page.version });
  assert.equal(done.ok, true);
  assert.match(ask().reason, /already approved/);
  assert.equal(page.getState().approval.for_current_plan, true);
  page.updatePlan({ speed: 1.2 });
  assert.equal(page.getState().approval.for_current_plan, false);
});

test("the approval dialog shows real details, or the site's refusal", () => {
  const page = openPage();
  const item = () => ({ action: "approve_mission", origin: "https://x.example", effect: "irreversible", arguments: { approverName: "Asha", expectedVersion: page.version } });
  assert.match(AssistantMount.dialogContent(item()).refusal, /simulation/);
  page.runSimulation();
  assert.equal(AssistantMount.dialogContent(item()).details["Approved by"], "Asha");
});

test("the latest request for live sea data wins", async (t) => {
  const page = openPage();
  const waiting = [];
  t.mock.method(globalThis, "fetch", () => new Promise((resolve) => waiting.push(resolve)));
  const answer = (temperature) => ({ ok: true, json: async () => ({ current: { time: "2026-12-23T00:00", sea_surface_temperature: temperature, wave_height: 1, ocean_current_velocity: 3.6, wind_speed_10m: 4 } }) });
  const first = page.loadConditions({ place: "goa" });
  const second = page.loadConditions({ place: "bergen" });
  waiting.slice(2).forEach((resolve) => resolve(answer(7)));
  assert.equal((await second).ok, true);
  waiting.slice(0, 2).forEach((resolve) => resolve(answer(28)));
  assert.equal((await first).ok, false);
  assert.equal(page.plan.temperature, 7);
  assert.equal(page.plan.current, 1); // 3.6 km/h is 1 m/s
});

test("undo restores the plan and its water source", () => {
  const page = openPage();
  page.source = { place: "Test" };
  page.updatePlan({ temperature: 10 });
  assert.equal(page.source, null);
  page.undo();
  assert.equal(page.source.place, "Test");
  assert.equal(page.undo().ok, false);
});
