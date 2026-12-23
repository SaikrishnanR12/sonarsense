import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_PLAN, GOALS, applyChanges, compareFrequencies, describeComparison, evaluate, findBest, layLines, simulate, waypoints } from "../js/planner.js";

const status = (changes, id) => evaluate({ ...DEFAULT_PLAN, ...changes }).checks.find((item) => item.id === id)?.status;

test("the starting plan is ready", () => assert.equal(evaluate(DEFAULT_PLAN).ready, true));

test("bad changes are refused and leave the plan alone", () => {
  for (const changes of [{ speed: 9 }, { speed: NaN }, { nonsense: 1 }, { centerX: 0 }, { altitude: 59 }, { speed: "2" }]) {
    const result = applyChanges(DEFAULT_PLAN, changes);
    assert.equal(result.ok, false);
    assert.ok(result.reason);
  }
  assert.equal(DEFAULT_PLAN.speed, 1.5);
});

test("each safety check can fail", () => {
  assert.equal(status({ centerX: 2900, centerY: 900 }, "zones"), "fail");
  assert.equal(status({ centerX: 300, centerY: 1500, areaWidth: 100, areaHeight: 100 }, "zones"), "fail");
  assert.equal(status({ altitude: 4 }, "altitude"), "fail");
  assert.equal(status({ waterDepth: 400 }, "depth"), "fail");
  assert.equal(status({ current: 1.4 }, "current"), "fail");
  assert.equal(status({ waves: 3 }, "waves"), "fail");
  assert.equal(status({ altitude: 6, areaWidth: 1800, areaHeight: 1800 }, "battery"), "fail");
  assert.equal(status({ frequency: 30, objectSize: 0.5 }, "sonar"), "fail");
  assert.equal(status({ altitude: 100, waterDepth: 200, speed: 2.5, objectSize: 0.8, frequency: 500, waves: 0 }, "sonar"), "fail");
});

test("a current as fast as the vehicle never gives a finite time", () => {
  const result = evaluate({ ...DEFAULT_PLAN, speed: 1, current: 1 });
  assert.equal(result.time, Infinity);
  assert.equal(result.ready, false);
});

test("survey strips reach both edges and overlap at least as asked", () => {
  for (const overlap of [0, 15, 40]) {
    const plan = { ...DEFAULT_PLAN, overlap };
    const { sonar } = evaluate(plan);
    const { lines, spacing, across } = layLines(plan, sonar.swath);
    assert.ok(spacing <= sonar.swath * (1 - overlap / 100) + 1e-9);
    const top = plan.centerY - across / 2;
    assert.ok(Math.abs(lines[0].from.y - sonar.swath / 2 - top) < 1e-6);
    assert.ok(Math.abs(lines.at(-1).from.y + sonar.swath / 2 - (top + across)) < 1e-6);
  }
});

test("every recommended plan passes every check", () => {
  for (const goal of GOALS) {
    const found = findBest(DEFAULT_PLAN, goal);
    assert.ok(found.options.length > 0);
    for (const { settings } of found.options) {
      assert.equal(evaluate({ ...DEFAULT_PLAN, ...settings }).ready, true);
    }
  }
});

test("the fastest plan is no slower than the others", () => {
  const [fast] = findBest(DEFAULT_PLAN, "fastest").options;
  const [fine] = findBest(DEFAULT_PLAN, "finest_detail").options;
  assert.ok(fast.time_h <= fine.time_h);
  assert.ok(fine.spot_at_edge_m <= fast.spot_at_edge_m);
});

test("the comparison's conclusion fits the plan", () => {
  const low = describeComparison(compareFrequencies(DEFAULT_PLAN));
  assert.match(low, /Not usable for this plan: 50 kHz/);
  assert.match(low, /500 kHz, loses no width/);
  const high = describeComparison(compareFrequencies({ ...DEFAULT_PLAN, waterDepth: 200, altitude: 100, objectSize: 20 }));
  assert.match(high, /500 kHz, covers only .* echoes getting too weak/);
  assert.match(describeComparison(compareFrequencies({ ...DEFAULT_PLAN, objectSize: 0.3, altitude: 50 }, [50])), /None/);
});

test("an impossible survey says what blocks it", () => {
  const found = findBest({ ...DEFAULT_PLAN, waves: 5 }, "fastest");
  assert.deepEqual(found.options, []);
  assert.deepEqual(found.blocked_by, ["waves"]);
});

test("simulation is repeatable, and overlap and position fixes close gaps on average", () => {
  assert.equal(simulate(DEFAULT_PLAN).coverage, simulate(DEFAULT_PLAN).coverage);
  const mean = (overlap, fixEvery = 4000) => {
    let sum = 0;
    for (let i = 0; i < 25; i += 1) {
      sum += simulate({ ...DEFAULT_PLAN, objectSize: 1, overlap, fixEvery, centerX: 1500 + i * 10 }).coverage;
    }
    return sum / 25;
  };
  assert.ok(mean(0) < mean(20) && mean(20) < mean(50));
  assert.ok(mean(20, 1000) > mean(20) && mean(30, 1000) > 0.99);
});

test("a tall area simulates too, and waypoints start and end at the launch point", () => {
  const plan = { ...DEFAULT_PLAN, areaWidth: 500, areaHeight: 1500 };
  const run = simulate(plan);
  assert.equal(run.ok, true);
  assert.equal(run.grid.alongX, false);
  const points = waypoints(plan);
  assert.equal(points[0].kind, "launch");
  assert.equal(points.at(-1).kind, "recover");
  assert.equal(points.length, evaluate(plan).route.lines.length * 2 + 2);
});
