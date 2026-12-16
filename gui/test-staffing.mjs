import assert from "node:assert/strict";
import { staffingAnswer } from "./src/services/answers.ts";
const row = {
  name: "Sample",
  stream: "Frontend",
  matched: ["Image pairing"],
  reasons: ["Confirm availability"],
};
const result = {
  picks: [],
  others: [row],
  groups: { Frontend: [row] },
  exclusions: { Frontend: [{ reason: "Project role is QA" }] },
};
const who = staffingAnswer(result, "Who can take this item?");
const why = staffingAnswer(result, "Why were others excluded?");
assert.match(who, /Sample/);
assert.match(why, /Project role is QA/);
assert.doesNotMatch(why, /Sample/);
assert.notEqual(who, why);
console.log("Ask Pilot answer checks passed");
