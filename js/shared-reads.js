// The two calculators the page's agents and other sites' agents both use. They are pure:
// they take numbers, return numbers, and never see a page or a visitor's plan.
import { DEFAULT_PLAN, FIELDS, FREQUENCIES, GOALS, applyChanges, compareFrequencies, describeComparison, findBest } from "./planner.js";

const TASK_FIELDS = ["objectSize", "waterDepth", "areaWidth", "areaHeight", "temperature", "salinity", "wind", "current", "waves"];

/** JSON Schema for some plan fields, with the same limits the planner enforces. */
export function fieldSchemas(names) {
  return Object.fromEntries(names.map((name) => {
    const { label, unit, min, max } = FIELDS[name];
    return [name, { type: "number", minimum: min, maximum: max, description: `${label}, ${unit}.` }];
  }));
}

export class SharedReads {
  static compareDefinition(start) {
    return {
      name: "compare_sonar_frequencies",
      description: "Calculate what each sonar frequency gives for a survey: strip width, what limits it, spot size, absorption, time and failed checks. Changes nothing. Call it for any question about choosing a frequency, or why one is better. Leave out a value to use the one already in the plan, or a typical one when there is no plan. The result lists the values it used.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          frequencies: { type: "array", minItems: 1, maxItems: 8, items: { type: "number", minimum: 30, maximum: 500 }, description: `In kHz. Default ${FREQUENCIES.join(", ")}.` },
          ...fieldSchemas([...TASK_FIELDS, "altitude", "speed"]),
        },
      },
      execute: ({ frequencies, ...changes }) => SharedReads.run(start(), changes, (plan) => {
        const rows = compareFrequencies(plan, frequencies);
        return { conclusion: describeComparison(rows), frequencies: rows };
      }, ["altitude", "speed"]),
    };
  }

  static bestDefinition(start) {
    return {
      name: "find_best_survey_plans",
      description: "Search hundreds of combinations of frequency, height and speed, and return up to three that pass every check, best first. Changes nothing. Call it when someone wants the fastest, cheapest or most detailed plan, or asks if a survey is possible at all. Leave out a value to use the one already in the plan, or a typical one when there is no plan. With no options, blocked_by names the checks that always fail.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["goal"],
        properties: {
          goal: { type: "string", enum: [...GOALS], description: "What matters most." },
          ...fieldSchemas(TASK_FIELDS),
        },
      },
      execute: ({ goal, ...changes }) => SharedReads.run(start(), changes, (plan) => findBest(plan, goal)),
    };
  }

  static run(plan, changes, calculate, extra = []) {
    // Height is searched or defaulted, so keep it possible when only the depth is given.
    const depth = changes.waterDepth ?? plan.waterDepth;
    const altitude = changes.altitude ?? Math.min(plan.altitude, depth - 2);
    const checked = applyChanges(plan, { ...changes, altitude });
    if (!checked.ok) {
      return checked;
    }
    const used = Object.fromEntries([...TASK_FIELDS, ...extra].map((name) => [name, checked.plan[name]]));
    return { ok: true, values_used: used, ...calculate(checked.plan) };
  }

  /** A typical task, for callers with no plan on this page. */
  static typical() {
    return { ...DEFAULT_PLAN };
  }
}
