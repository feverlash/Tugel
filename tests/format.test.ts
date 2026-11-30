import test from "node:test";
import assert from "node:assert/strict";
import {
  applyTimeOfDay,
  formatCompactDuration,
  formatStopwatch,
  parseDateTimeLocalToUnix,
} from "../src/utils/format.ts";

test("formatStopwatch formats HH:MM:SS cleanly", () => {
  assert.equal(formatStopwatch(0), "00:00:00");
  assert.equal(formatStopwatch(65), "00:01:05");
  assert.equal(formatStopwatch(3661), "01:01:01");
  assert.equal(formatStopwatch(-10), "00:00:00");
});

test("formatCompactDuration formats hours, minutes, and seconds", () => {
  assert.equal(formatCompactDuration(0), "0m");
  assert.equal(formatCompactDuration(42), "42s");
  assert.equal(formatCompactDuration(1500), "25m");
  assert.equal(formatCompactDuration(4200), "1h 10m");
});

test("applyTimeOfDay updates local hours and minutes on same date", () => {
  const base = parseDateTimeLocalToUnix("2026-11-26", "08:00");
  assert.ok(base !== null);
  const updated = applyTimeOfDay(base, "14:35");
  assert.ok(updated !== null);
  assert.equal(updated - base, (6 * 60 + 35) * 60);
  assert.equal(applyTimeOfDay(base, "99:00"), null);
});
