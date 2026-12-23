// The survey planner's rules: limits, coverage, checks, search and simulation.
// Nothing here touches the page, so the page, the agents, the bridge for other sites and
// the tests all run exactly the same code.
import { sonarPerformance } from "./acoustics.js";

/** How far the land reaches east (m) at a distance south of the chart's top edge. */
export const coast = (y) => 285 + 48 * Math.sin(y / 330) + 26 * Math.sin(y / 125 + 1);

/** The practice chart, in metres from its north-west corner (x east, y south). */
export const CHART = Object.freeze({
  width: 4000,
  height: 3000,
  launch: { x: 390, y: 2050 },
  zones: [
    { id: "reserve", name: "Coral reserve", kind: "circle", x: 3250, y: 800, r: 430 },
    { id: "anchorage", name: "Ship anchorage", kind: "rect", x: 2500, y: 2350, width: 1100, height: 420 },
  ],
});

/** Assumed vehicle: a small survey AUV. */
export const VEHICLE = Object.freeze({
  batteryWh: 1900,
  reserveShare: 0.2,
  hotelW: 60,
  sonarW: 40,
  dragW: 15, // propulsion power = dragW x speed cubed
  depthRatingM: 300,
  minAltitudeM: 5,
  driftShare: 0.006, // position error as a share of the distance since the last fix
  fixTimeS: 180, // time to stop and take one position fix
});

/** Every plan field an agent or a visitor can set, with its limits. */
export const FIELDS = Object.freeze({
  centerX: { label: "Survey centre, east", unit: "m", min: 0, max: 4000 },
  centerY: { label: "Survey centre, south", unit: "m", min: 0, max: 3000 },
  areaWidth: { label: "Area width", unit: "m", min: 100, max: 3500 },
  areaHeight: { label: "Area height", unit: "m", min: 100, max: 2800 },
  waterDepth: { label: "Water depth", unit: "m", min: 10, max: 400 },
  altitude: { label: "Height above seabed", unit: "m", min: 3, max: 150 },
  speed: { label: "Speed", unit: "m/s", min: 0.5, max: 2.5 },
  overlap: { label: "Overlap between strips", unit: "%", min: 0, max: 60 },
  fixEvery: { label: "Distance between position fixes", unit: "m", min: 500, max: 10000 },
  frequency: { label: "Sonar frequency", unit: "kHz", min: 30, max: 500 },
  objectSize: { label: "Smallest object to find", unit: "m", min: 0.3, max: 20 },
  temperature: { label: "Water temperature", unit: "°C", min: -2, max: 35 },
  salinity: { label: "Salinity", unit: "PSU", min: 0, max: 42 },
  wind: { label: "Wind", unit: "m/s", min: 0, max: 30 },
  current: { label: "Current", unit: "m/s", min: 0, max: 3 },
  waves: { label: "Wave height", unit: "m", min: 0, max: 12 },
});

export const DEFAULT_PLAN = Object.freeze({
  centerX: 1900,
  centerY: 1300,
  areaWidth: 1400,
  areaHeight: 900,
  waterDepth: 60,
  altitude: 25,
  speed: 1.5,
  overlap: 15,
  fixEvery: 4000,
  frequency: 200,
  objectSize: 2,
  temperature: 26,
  salinity: 35,
  wind: 5,
  current: 0.2,
  waves: 0.6,
});

export const GOALS = Object.freeze(["fastest", "least_energy", "finest_detail"]);
export const FREQUENCIES = Object.freeze([50, 75, 100, 150, 200, 300, 400, 500]);
const ALTITUDES = [5, 7.5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 125, 150];
const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5];

const LIMIT_WORDS = {
  fan: "the edge of the sonar's fan",
  echo: "echoes getting too weak",
  detail: "the beam's spot getting larger than the object",
};

export const round = (value, digits = 2) => Number(value.toFixed(digits));

/** Check proposed changes. Returns {ok: true, plan} or {ok: false, reason, field}. */
export function applyChanges(plan, changes) {
  const next = { ...plan };
  for (const [field, value] of Object.entries(changes)) {
    const rule = FIELDS[field];
    if (!rule) {
      return { ok: false, field, reason: `There is no setting called "${field}".` };
    }
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return { ok: false, field, reason: `${rule.label} must be a number.` };
    }
    if (value < rule.min || value > rule.max) {
      return { ok: false, field, reason: `${rule.label} must be between ${rule.min} and ${rule.max} ${rule.unit}.` };
    }
    next[field] = value;
  }
  const outside = next.centerX - next.areaWidth / 2 < 0 || next.centerX + next.areaWidth / 2 > CHART.width
    || next.centerY - next.areaHeight / 2 < 0 || next.centerY + next.areaHeight / 2 > CHART.height;
  if (outside) {
    return { ok: false, field: "area", reason: "The survey area must fit inside the 4000 m by 3000 m chart. Move it or make it smaller." };
  }
  if (next.altitude > next.waterDepth - 2) {
    return { ok: false, field: "altitude", reason: `At ${next.altitude} m above the seabed in ${next.waterDepth} m of water, the vehicle would be less than 2 m below the surface.` };
  }
  return { ok: true, plan: next };
}

const water = (plan) => ({
  temperature: plan.temperature,
  salinity: plan.salinity,
  wind: plan.wind,
  depth: plan.waterDepth - plan.altitude,
});

function touchesZone(plan, zone) {
  const left = plan.centerX - plan.areaWidth / 2;
  const right = left + plan.areaWidth;
  const top = plan.centerY - plan.areaHeight / 2;
  const bottom = top + plan.areaHeight;
  if (zone.kind === "circle") {
    const dx = zone.x - Math.min(Math.max(zone.x, left), right);
    const dy = zone.y - Math.min(Math.max(zone.y, top), bottom);
    return Math.hypot(dx, dy) < zone.r;
  }
  return left < zone.x + zone.width && right > zone.x && top < zone.y + zone.height && bottom > zone.y;
}

function inZone(point, zone) {
  if (zone.kind === "circle") {
    return Math.hypot(point.x - zone.x, point.y - zone.y) < zone.r;
  }
  return point.x > zone.x && point.x < zone.x + zone.width && point.y > zone.y && point.y < zone.y + zone.height;
}

function touchesLand(plan) {
  const top = plan.centerY - plan.areaHeight / 2;
  for (let y = top; y <= top + plan.areaHeight; y += 10) {
    if (coast(y) > plan.centerX - plan.areaWidth / 2) {
      return true;
    }
  }
  return false;
}

function crossesLand(from, to) {
  for (let i = 0; i <= 200; i += 1) {
    const share = i / 200;
    if (coast(from.y + (to.y - from.y) * share) > from.x + (to.x - from.x) * share) {
      return true;
    }
  }
  return false;
}

function crossesZone(from, to, zone) {
  for (let i = 0; i <= 200; i += 1) {
    const share = i / 200;
    if (inZone({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share }, zone)) {
      return true;
    }
  }
  return false;
}

/** Lay out parallel survey lines along the area's longer side. */
export function layLines(plan, swath) {
  const alongX = plan.areaWidth >= plan.areaHeight;
  const length = alongX ? plan.areaWidth : plan.areaHeight;
  const across = alongX ? plan.areaHeight : plan.areaWidth;
  const wanted = swath * (1 - plan.overlap / 100);
  const count = swath >= across ? 1 : Math.ceil((across - swath) / wanted) + 1;
  const spacing = count > 1 ? (across - swath) / (count - 1) : 0;
  const first = count > 1 ? -across / 2 + swath / 2 : 0;
  const at = (along, offset) => (alongX
    ? { x: plan.centerX + along, y: plan.centerY + offset }
    : { x: plan.centerX + offset, y: plan.centerY + along });
  const lines = [];
  for (let i = 0; i < count; i += 1) {
    const side = i % 2 ? 1 : -1;
    lines.push({ from: at((side * length) / 2, first + i * spacing), to: at((-side * length) / 2, first + i * spacing) });
  }
  return { alongX, length, across, spacing, lines };
}

function check(id, label, status, detail) {
  return { id, label, status, detail };
}

function runChecks(plan, sonar, route, time, batteryShare) {
  const checks = [];
  if (sonar.usable) {
    checks.push(check("sonar", "Sonar sees the seabed", "pass", `Usable strip ${round(sonar.swath, 1)} m wide, limited by ${LIMIT_WORDS[sonar.limitedBy]}.`));
    const pingGap = plan.speed * sonar.pingInterval;
    checks.push(check("detail", "Object is hit at least twice", pingGap <= plan.objectSize / 2 ? "pass" : "fail",
      `One ping every ${round(pingGap, 2)} m; a ${plan.objectSize} m object needs one every ${round(plan.objectSize / 2, 2)} m.`));
  } else {
    checks.push(check("sonar", "Sonar sees the seabed", "fail", sonar.limitedBy === "detail"
      ? `Even close to straight down, the beam's spot is about ${round(sonar.spotSize, 2)} m, too large for a ${plan.objectSize} m object. Fly lower or raise the frequency.`
      : "The echo is too weak even close to straight down. Fly lower or reduce the frequency."));
  }
  if (route) {
    checks.push(check("battery", "Battery keeps its reserve", batteryShare > 1 - VEHICLE.reserveShare ? "fail" : batteryShare > 0.7 ? "warn" : "pass",
      `Uses ${round(batteryShare * 100, 0)}% of the battery over ${round(time / 3600, 1)} h. ${VEHICLE.reserveShare * 100}% must be left.`));
  }
  const depth = plan.waterDepth - plan.altitude;
  checks.push(check("depth", "Within depth rating", depth > VEHICLE.depthRatingM ? "fail" : "pass",
    `Runs ${round(depth, 1)} m deep. The vehicle is rated to ${VEHICLE.depthRatingM} m.`));
  checks.push(check("altitude", "Clear of the seabed", plan.altitude < VEHICLE.minAltitudeM ? "fail" : "pass",
    `Flies ${plan.altitude} m above the seabed. The minimum is ${VEHICLE.minAltitudeM} m.`));
  const hit = CHART.zones.filter((zone) => touchesZone(plan, zone));
  const crossed = route ? CHART.zones.filter((zone) => !hit.includes(zone) && route.transits.some(([a, b]) => crossesZone(a, b, zone))) : [];
  const onLand = touchesLand(plan);
  const zoneText = [
    onLand ? "The area overlaps the land." : "",
    !onLand && route?.transits.some(([a, b]) => crossesLand(a, b)) ? "The trip to or from the area crosses the land." : "",
    ...hit.map((zone) => `The area overlaps the ${zone.name}.`),
    ...crossed.map((zone) => `The trip to or from the area crosses the ${zone.name}.`),
  ].filter(Boolean).join(" ");
  checks.push(check("zones", "Clear of land and no-go zones", zoneText ? "fail" : "pass", zoneText || "The area and the trips to and from it avoid the land and both no-go zones."));
  const ratio = plan.current / plan.speed;
  checks.push(check("current", "Vehicle can beat the current", ratio > 0.5 ? "fail" : ratio > 0.3 ? "warn" : "pass",
    `The current is ${round(ratio * 100, 0)}% of the vehicle's speed. The limit is 50%.`));
  checks.push(check("waves", "Safe to launch and recover", plan.waves > 2 ? "fail" : plan.waves > 1.25 ? "warn" : "pass",
    `Waves are ${plan.waves} m. The assumed limit for a small boat is 2 m.`));
  const valid = plan.temperature >= 2 && plan.temperature <= 30 && plan.salinity >= 25 && plan.salinity <= 40;
  if (!valid) {
    checks.push(check("model", "Inside the formula's range", "warn", "The sound speed formula is valid for 2 to 30 °C and 25 to 40 PSU. Treat the results as rough."));
  }
  return checks;
}

/** Work out everything about a plan: sonar, route, time, energy and checks. */
export function evaluate(plan) {
  const sonar = sonarPerformance(plan, water(plan));
  let route = null;
  let time = 0;
  let energy = 0;
  if (sonar.usable) {
    const layout = layLines(plan, sonar.swath);
    const last = layout.lines.at(-1);
    const transits = [[CHART.launch, layout.lines[0].from], [last.to, CHART.launch]];
    const survey = layout.lines.length * layout.length;
    const turns = (layout.lines.length - 1) * Math.max((Math.PI / 2) * layout.spacing, 30);
    const transit = transits.reduce((sum, [a, b]) => sum + Math.hypot(a.x - b.x, a.y - b.y), 0);
    // Out against the current and back with it takes longer than still water.
    const slow = plan.current < plan.speed ? plan.speed ** 2 / (plan.speed ** 2 - plan.current ** 2) : Infinity;
    const distance = survey + turns + transit;
    const fixes = Math.floor(survey / plan.fixEvery);
    time = (distance / plan.speed) * slow + fixes * VEHICLE.fixTimeS;
    energy = ((VEHICLE.hotelW + VEHICLE.sonarW + VEHICLE.dragW * plan.speed ** 3) * time) / 3600;
    route = { ...layout, transits, distance, survey };
  }
  const batteryShare = energy / VEHICLE.batteryWh;
  const checks = runChecks(plan, sonar, route, time, batteryShare);
  return {
    sonar,
    route,
    time,
    energy,
    batteryShare,
    checks,
    ready: checks.every((item) => item.status !== "fail"),
  };
}

/** The numbers people and agents need, rounded and with units in the names. */
export function summarise(plan, result = evaluate(plan)) {
  const { sonar, route } = result;
  return {
    ready: result.ready,
    sonar: {
      usable: sonar.usable,
      strip_width_m: round(sonar.swath, 1),
      strip_limited_by: LIMIT_WORDS[sonar.limitedBy],
      smallest_spot_at_edge_m: round(sonar.spotSize, 2),
      echo_margin_db: round(sonar.echoMargin, 1),
      sound_speed_m_s: round(sonar.soundSpeed, 1),
      absorption_db_per_km: round(sonar.absorption, 1),
    },
    route: route && {
      lines: route.lines.length,
      distance_km: round(route.distance / 1000, 1),
      time_h: Number.isFinite(result.time) ? round(result.time / 3600, 2) : null,
      battery_used_percent: Number.isFinite(result.batteryShare) ? round(result.batteryShare * 100, 0) : null,
    },
    checks: result.checks.map(({ id, status, detail }) => ({ id, status, detail })),
  };
}

/** Compare frequencies for one plan. Changes nothing. */
export function compareFrequencies(plan, frequencies = FREQUENCIES) {
  return frequencies.map((frequency) => {
    const result = evaluate({ ...plan, frequency });
    const text = summarise({ ...plan, frequency }, result);
    return {
      frequency_khz: frequency,
      usable: text.sonar.usable,
      strip_width_m: text.sonar.strip_width_m,
      strip_limited_by: text.sonar.strip_limited_by,
      spot_at_edge_m: text.sonar.smallest_spot_at_edge_m,
      absorption_db_per_km: text.sonar.absorption_db_per_km,
      time_h: text.route?.time_h ?? null,
      failed_checks: result.checks.filter((item) => item.status === "fail").map((item) => item.id),
    };
  });
}

/** Say in words what a comparison shows, so no agent has to work it out. */
export function describeComparison(rows) {
  const usable = rows.filter((row) => row.usable).sort((a, b) => a.frequency_khz - b.frequency_khz);
  if (!usable.length) {
    return "None of these frequencies gives a usable strip for this plan.";
  }
  const unusable = rows.filter((row) => !row.usable).map((row) => row.frequency_khz);
  const widest = Math.max(...usable.map((row) => row.strip_width_m));
  const best = usable.filter((row) => row.strip_width_m === widest).map((row) => row.frequency_khz);
  const top = usable.at(-1);
  return [
    unusable.length ? `Not usable for this plan: ${unusable.join(", ")} kHz.` : "",
    `The widest strip is ${widest} m, at ${best.join(", ")} kHz.`,
    top.strip_width_m === widest
      ? `The highest one compared, ${top.frequency_khz} kHz, loses no width at this height and has the smallest spot, so it is a good choice here. It would lose width if the vehicle flew high enough for its echoes to get too weak.`
      : `The highest usable one, ${top.frequency_khz} kHz, covers only ${top.strip_width_m} m, because of ${top.strip_limited_by}.`,
  ].filter(Boolean).join(" ");
}

/**
 * Search frequency, height and speed for the best plan. Every option returned passes
 * every check. With none, says which checks stop it.
 */
export function findBest(plan, goal = "fastest") {
  const blockers = {};
  const options = [];
  let tried = 0;
  for (const frequency of FREQUENCIES) {
    for (const altitude of ALTITUDES) {
      if (altitude > plan.waterDepth - 2) {
        continue;
      }
      for (const speed of SPEEDS) {
        const candidate = { ...plan, frequency, altitude, speed };
        const result = evaluate(candidate);
        tried += 1;
        if (result.ready) {
          options.push({ candidate, result });
        } else {
          for (const item of result.checks) {
            if (item.status === "fail") {
              blockers[item.id] = (blockers[item.id] || 0) + 1;
            }
          }
        }
      }
    }
  }
  const score = {
    fastest: ({ result }) => result.time,
    least_energy: ({ result }) => result.energy,
    finest_detail: ({ result }) => result.sonar.spotSize * 1e6 + result.time,
  }[goal];
  options.sort((a, b) => score(a) - score(b));
  const best = [];
  for (const option of options) {
    if (best.length < 3 && !best.some((item) => item.candidate.frequency === option.candidate.frequency)) {
      best.push(option);
    }
  }
  return {
    goal,
    plans_tried: tried,
    plans_that_pass: options.length,
    options: best.map(({ candidate, result }) => ({
      settings: { frequency: candidate.frequency, altitude: candidate.altitude, speed: candidate.speed },
      strip_width_m: round(result.sonar.swath, 1),
      spot_at_edge_m: round(result.sonar.spotSize, 2),
      time_h: round(result.time / 3600, 2),
      battery_used_percent: round(result.batteryShare * 100, 0),
    })),
    blocked_by: options.length ? [] : Object.entries(blockers).filter(([, count]) => count === tried).map(([id]) => id),
    most_common_problems: Object.entries(blockers).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => id),
  };
}

/** Small seeded random generator, so the same plan always gives the same simulation. */
function seeded(text) {
  let state = 2166136261;
  for (const char of text) {
    state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const gauss = (random) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

/**
 * Run the plan with realistic position drift and see what the sonar really covers.
 *
 * The vehicle drifts sideways between position fixes, so strips can leave gaps when the
 * overlap is small or the fixes are far apart. Test objects sit at random places in the area.
 */
export function simulate(plan) {
  const result = evaluate(plan);
  if (!result.route) {
    return { ok: false, reason: "The sonar cannot see the seabed with these settings, so there is nothing to simulate." };
  }
  const { route, sonar } = result;
  const random = seeded(JSON.stringify(plan));
  const columns = 200;
  const rows = Math.max(40, Math.min(200, Math.round((columns * route.across) / route.length)));
  const seen = new Uint8Array(columns * rows);
  const tracks = [];
  let travelled = 0;
  let drift = gauss(random);
  let sinceFix = 0;
  route.lines.forEach((line, index) => {
    const offset = route.lines.length > 1 ? -route.across / 2 + sonar.swath / 2 + index * route.spacing : 0;
    const track = [];
    for (let step = 0; step < columns; step += 1) {
      const column = index % 2 ? columns - 1 - step : step;
      travelled += route.length / columns;
      sinceFix += route.length / columns;
      if (sinceFix > plan.fixEvery) {
        sinceFix = 0;
        drift = gauss(random);
      }
      const middle = offset + drift * VEHICLE.driftShare * sinceFix;
      const low = Math.max(0, Math.ceil(((middle - sonar.swath / 2 + route.across / 2) / route.across) * rows - 0.5));
      const high = Math.min(rows - 1, Math.floor(((middle + sonar.swath / 2 + route.across / 2) / route.across) * rows - 0.5));
      for (let row = low; row <= high; row += 1) {
        seen[row * columns + column] = 1;
      }
      if (step % 20 === 0 || step === columns - 1) {
        track.push({ along: ((column + 0.5) / columns - 0.5) * route.length, across: middle });
      }
    }
    tracks.push(track);
  });
  const objects = [];
  for (let i = 0; i < 10; i += 1) {
    const u = random();
    const v = random();
    const cell = Math.floor(v * rows) * columns + Math.floor(u * columns);
    objects.push({ along: (u - 0.5) * route.length, across: (v - 0.5) * route.across, found: seen[cell] === 1 });
  }
  const covered = seen.reduce((sum, value) => sum + value, 0) / seen.length;
  return {
    ok: true,
    coverage: covered,
    missedArea: (1 - covered) * plan.areaWidth * plan.areaHeight,
    objects,
    found: objects.filter((item) => item.found).length,
    grid: { columns, rows, seen, alongX: route.alongX },
    tracks,
  };
}

/** Waypoints in order, for the mission file. */
export function waypoints(plan) {
  const { route } = evaluate(plan);
  if (!route) {
    return [];
  }
  const depth = round(plan.waterDepth - plan.altitude, 1);
  const point = (kind, { x, y }, depthM) => ({ kind, east_m: round(x, 1), south_m: round(y, 1), depth_m: depthM });
  return [
    point("launch", CHART.launch, 0),
    ...route.lines.flatMap((line) => [point("line_start", line.from, depth), point("line_end", line.to, depth)]),
    point("recover", CHART.launch, 0),
  ];
}
