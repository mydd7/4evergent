import { test } from "node:test";
import assert from "node:assert/strict";
import { clampLimit, clampOffset, isOffsetAtCeiling, MAX_OFFSET } from "../src/pagination.js";
import { validateScheduleExpression } from "../src/schedule-validation.js";

test("pagination bounds handle missing, non-finite and oversized values", () => {
  for (const value of [undefined, null, NaN, Infinity, -1, 0]) {
    assert.equal(clampOffset(value), 0);
    assert.equal(clampLimit(value), 50);
    assert.equal(isOffsetAtCeiling(value), false);
  }
  assert.equal(clampOffset(2.9), 2);
  assert.equal(clampOffset(MAX_OFFSET + 1), MAX_OFFSET);
  assert.equal(clampLimit(9.9, 5), 5);
  assert.equal(clampLimit(undefined, 20, 12), 12);
  assert.equal(isOffsetAtCeiling(MAX_OFFSET - 1), false);
  assert.equal(isOffsetAtCeiling(MAX_OFFSET), true);
});

test("schedule expressions support lists, ranges and steps in every field", () => {
  const from = new Date("2024-01-01T00:00:00.000Z");
  for (const expression of [
    "1,2 0,1 1,2 1,2 1,2",
    "1-2 0-1 1-2 1-2 1-2",
    "0/1 0/1 1/1 1/1 1/1",
    "*/1 */1 */1 */1 */1",
  ]) {
    assert.deepEqual(validateScheduleExpression(expression, "UTC", from), {
      valid: true, nextRunAt: "2024-01-01T00:01:00.000Z",
    });
  }
});
