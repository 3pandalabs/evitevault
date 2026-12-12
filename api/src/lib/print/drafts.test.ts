import assert from "node:assert/strict";
import { test } from "node:test";
import { draftProblem, draftTargetKey, PRINT_DRAFT_MAX_BYTES } from "./draftPolicy.js";

test("print draft targets are per event or greeting", () => {
  assert.equal(draftTargetKey({ kind: "event", eventId: "e1" }), "event:e1");
  assert.equal(draftTargetKey({ kind: "greeting", greetingId: "g1" }), "greeting:g1");
});

test("a draft must be a plain object under the size cap", () => {
  assert.equal(draftProblem({ v: 1, mailIt: ["a"] }), null);
  assert.equal(draftProblem(null), "bad_draft");
  assert.equal(draftProblem([1, 2]), "bad_draft");
  assert.equal(draftProblem("x"), "bad_draft");
  assert.equal(draftProblem({ big: "x".repeat(PRINT_DRAFT_MAX_BYTES) }), "draft_too_large");
});
