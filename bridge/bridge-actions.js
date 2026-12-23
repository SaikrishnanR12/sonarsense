// The reads this site shares with every other agentic website. They are calculators over
// public formulas: they take numbers and return numbers. They run in a hidden frame that
// has no page, so they cannot see or change anyone's plan.
import { SharedReads } from "../js/shared-reads.js";

const shared = { availability: "bridge", callerOrigins: ["*"] };

export function registerActions(actions) {
  actions.register({ ...SharedReads.compareDefinition(SharedReads.typical), ...shared });
  actions.register({ ...SharedReads.bestDefinition(SharedReads.typical), ...shared });
}
