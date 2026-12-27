import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { watchAttention } from "./attention.ts";

const AWAY = 1_000;

function harness() {
  let clock = 0;
  let pending: { run: () => void; at: number } | null = null;
  const target = new EventTarget();
  const controller = new AbortController();
  const changes: boolean[] = [];

  watchAttention(AWAY, (away) => changes.push(away), controller.signal, {
    target,
    now: () => clock,
    setTimer: (run, ms) => (pending = { run, at: clock + ms }),
    clearTimer: (timer) => {
      if (pending === timer) pending = null;
    },
  });

  return {
    changes,
    stop: () => controller.abort(),
    waiting: () => pending !== null,
    act: (event = "pointermove") => target.dispatchEvent(new Event(event)),
    advance(ms: number) {
      const end = clock + ms;
      while (pending && pending.at <= end) {
        const due = pending;
        pending = null;
        clock = due.at;
        due.run();
      }
      clock = end;
    },
  };
}

describe("watchAttention", () => {
  test("reports away once, after the whole window without interaction", () => {
    const h = harness();
    h.advance(AWAY - 1);
    assert.deepEqual(h.changes, []);
    h.advance(1);
    h.advance(AWAY * 5);
    assert.deepEqual(h.changes, [true]);
    assert.equal(h.waiting(), false);
  });

  test("interaction restarts the window", () => {
    const h = harness();
    h.advance(900);
    h.act("wheel");
    h.advance(999);
    assert.deepEqual(h.changes, []);
    h.advance(1);
    assert.deepEqual(h.changes, [true]);
  });

  test("interaction after going away reports back at once, and can go away again", () => {
    const h = harness();
    h.advance(AWAY);
    h.act("visibilitychange");
    h.act();
    assert.deepEqual(h.changes, [true, false]);
    h.advance(AWAY);
    assert.deepEqual(h.changes, [true, false, true]);
  });

  test("aborting stops the timer and the listeners", () => {
    const h = harness();
    h.stop();
    assert.equal(h.waiting(), false);
    h.act();
    h.advance(AWAY * 2);
    assert.deepEqual(h.changes, []);
  });
});
