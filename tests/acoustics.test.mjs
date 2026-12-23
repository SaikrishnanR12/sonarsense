// The expected values come from the Python model in the author's PROMETHEON project, run on
// the same inputs. 1550.744 m/s is also Mackenzie's published check value.
import assert from "node:assert/strict";
import test from "node:test";
import { absorption, beamWidth, noiseLevel, soundSpeed, sonarPerformance } from "../js/acoustics.js";

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-5, `${actual} is not ${expected}`);
const water = { temperature: 26, salinity: 35, depth: 35, wind: 5 };

test("sound speed matches the reference", () => {
  close(soundSpeed(25, 35, 1000), 1550.744027);
  close(soundSpeed(26, 35, 35), 1537.214207);
  close(soundSpeed(10, 34, 200), 1491.832543);
});

test("absorption, noise and beam width match the reference", () => {
  close(absorption(100, 26, 35, 35), 35.891109);
  close(absorption(400, 10, 34, 200), 97.595067);
  close(absorption(50, 4, 35, 300), 14.62549);
  close(noiseLevel(100, 5), 28.943648);
  close(noiseLevel(400, 0), 37.041734);
  close(noiseLevel(30, 12), 46.211202);
  close(beamWidth(200, 1530), 1.50195);
});

test("each limit of the strip can apply", () => {
  assert.equal(sonarPerformance({ frequency: 300, altitude: 25, objectSize: 2 }, water).limitedBy, "fan");
  assert.equal(sonarPerformance({ frequency: 100, altitude: 25, objectSize: 2 }, water).limitedBy, "detail");
  assert.equal(sonarPerformance({ frequency: 500, altitude: 100, objectSize: 20 }, water).limitedBy, "echo");
});

test("high frequencies lose range: the strip shrinks when flying high", () => {
  const strip = (frequency) => sonarPerformance({ frequency, altitude: 100, objectSize: 20 }, water).swath;
  assert.ok(strip(500) < strip(300) && strip(300) < strip(150));
});
