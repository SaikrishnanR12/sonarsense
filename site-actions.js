// Registers this page's operations with the agent runtime. Each one wraps a function the
// page's own buttons use, so agents and people follow the same rules.
import { App } from "./js/app.js";
import { PLACES } from "./js/conditions.js";
import { FIELDS } from "./js/planner.js";
import { SharedReads, fieldSchemas } from "./js/shared-reads.js";

const empty = { type: "object", properties: {}, additionalProperties: false };

class SiteActions {
  static registerActions(actions) {
    const plan = () => ({ ...App.page.plan });
    actions.register({
      name: "get_plan",
      description: "Read the survey plan on this page: settings, version, results, safety checks, no-go zones, the last simulation and any approval. Call it before answering about the plan, and again in each turn that needs it: the visitor can also change the page.",
      effect: "read",
      inputSchema: empty,
      execute: () => App.page.getState(),
    });
    actions.register({
      name: "update_plan",
      description: "Change one or more plan settings, when the visitor asks for a change or for a plan. Send every change in one call. Can be undone. Returns the new version, results and checks, or ok false with a reason and no change. Does not run the simulation.",
      effect: "write",
      inputSchema: { type: "object", additionalProperties: false, properties: fieldSchemas(Object.keys(FIELDS)) },
      execute: (args) => App.page.updatePlan(args),
    });
    actions.register({
      name: "undo_change",
      description: "Undo the last change to the plan, whoever made it. Call it only when the visitor asks.",
      effect: "write",
      inputSchema: empty,
      execute: () => App.page.undo(),
    });
    actions.register({
      name: "load_live_sea",
      description: "Put the sea's current surface temperature, waves, current and wind at a real place into the plan. Call it when the visitor names a place or asks about today's conditions. Give a listed place, or a latitude and longitude at sea. Can be undone. Changes only the water, not the chart.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          place: { type: "string", enum: Object.keys(PLACES), description: "A listed place." },
          latitude: { type: "number", minimum: -90, maximum: 90, description: "Degrees north. Only without place." },
          longitude: { type: "number", minimum: -180, maximum: 180, description: "Degrees east. Only without place." },
        },
      },
      execute: (args) => App.page.loadConditions(args),
    });
    actions.register({
      name: "run_simulation",
      description: "Simulate the current plan with position drift. Returns the coverage and how many test objects the sonar found. Call it when the visitor wants the plan tested, and after changing a plan they want to approve.",
      effect: "write",
      inputSchema: empty,
      execute: () => App.page.runSimulation(),
    });
    actions.register(SharedReads.compareDefinition(plan));
    actions.register(SharedReads.bestDefinition(plan));
    actions.register({
      name: "approve_mission",
      description: "Record a person's approval of the current plan. It cannot be undone. In the same turn, first call website_get_plan and use its version. The browser asks the visitor to confirm. The site refuses if a check fails, the plan was not simulated, or the version is old.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["approverName", "expectedVersion"],
        properties: {
          approverName: { type: "string", minLength: 1, maxLength: 60, description: "The name the visitor gave. Never make one up." },
          expectedVersion: { type: "integer", minimum: 1, description: "The version from website_get_plan in this turn." },
        },
      },
      execute: (args) => App.page.approve(args),
    });
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
