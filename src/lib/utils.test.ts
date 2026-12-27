import assert from "node:assert/strict";
import { test } from "node:test";
import { formatBytes, formatDate, relativeTime } from "./utils.ts";

test("a size that rounds up to 1024 moves to the next unit", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(1023), "1023 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(1048063), "1023 KB");
  assert.equal(formatBytes(1048575), "1.0 MB");
  assert.equal(formatBytes(1024 ** 3 - 1), "1.0 GB");
  assert.equal(formatBytes(5000 * 1024 ** 4), "5000 TB");
});

test("an age that rounds up to a full unit is told in that unit", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 0, 1) });
  const at = (seconds: number) => relativeTime(new Date(Date.now() + seconds * 1000));
  assert.equal(at(-59), "59 seconds ago");
  assert.equal(at(-59.7), "1 minute ago");
  assert.equal(at(-3560), "59 minutes ago");
  assert.equal(at(-3590), "1 hour ago");
  assert.equal(at(3590), "in 1 hour");
  assert.equal(at(-86300), "yesterday");
  assert.equal(at(-604000), "last week");
  assert.equal(at(-31000000), "last year");
});

test("a date is told in UTC wherever it is built", () => {
  const zone = process.env.TZ;
  process.env.TZ = "America/New_York";
  try {
    assert.equal(formatDate(new Date("2026-01-01")), "1 Jan 2026");
    assert.equal(formatDate("2026-01-01"), "1 Jan 2026");
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});
