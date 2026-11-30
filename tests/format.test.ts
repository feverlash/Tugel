import test from "node:test";
import assert from "node:assert/strict";
import {
  applyTimeOfDay,
  formatCompactDuration,
  formatStopwatch,
  parseDateTimeLocalToUnix,
  resolveEditedTimeRange,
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

test("applyTimeOfDay supports colon, dot, seconds, and preserves seconds when unchanged", () => {
  const base = parseDateTimeLocalToUnix("2026-11-26", "08:00:42");
  assert.ok(base !== null);

  const colonUpdated = applyTimeOfDay(base, "14:35");
  assert.ok(colonUpdated !== null);
  assert.equal(colonUpdated - base, (6 * 60 + 35) * 60 - 42);

  const dotUpdated = applyTimeOfDay(base, "14.35");
  assert.equal(dotUpdated, colonUpdated);

  const unchangedMinutes = applyTimeOfDay(base, "08:00");
  assert.equal(unchangedMinutes, base);

  const explicitSeconds = applyTimeOfDay(base, "09.15.10");
  assert.ok(explicitSeconds !== null);
  assert.equal(explicitSeconds - base, (1 * 60 + 15) * 60 - 32);

  assert.equal(applyTimeOfDay(base, "99:00"), null);
});

test("resolveEditedTimeRange validates bounds and computes preview duration", () => {
  const start = parseDateTimeLocalToUnix("2026-11-26", "09:00");
  const end = parseDateTimeLocalToUnix("2026-11-26", "10:00");
  assert.ok(start !== null && end !== null);

  const valid = resolveEditedTimeRange(start, end, "09:00", "10.45");
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.previewDurationSeconds, 105 * 60);
  }

  const reversed = resolveEditedTimeRange(start, end, "11:00", "10:00");
  assert.equal(reversed.ok, false);

  const active = resolveEditedTimeRange(start, null, "08:30", "", end);
  assert.equal(active.ok, true);
  if (active.ok) {
    assert.equal(active.endTs, null);
    assert.equal(active.previewDurationSeconds, 90 * 60);
  }
});
