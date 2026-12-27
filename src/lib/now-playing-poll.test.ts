import { test, describe, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { createPoll } from "./now-playing-poll.ts";

const EVERY = 30_000;

const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function harness() {
  const requests: { signal: AbortSignal; finish: () => void }[] = [];
  const page = { hidden: false };
  const poll = createPoll({
    load: (signal) =>
      new Promise((resolve) => {
        requests.push({ signal, finish: resolve });
        signal.addEventListener("abort", () => resolve());
      }),
    hidden: () => page.hidden,
    everyMs: EVERY,
  });
  return {
    poll,
    page,
    requests,
    async finish() {
      requests.at(-1)?.finish();
      await settle();
    },
    async requestsPerInterval() {
      const before = requests.length;
      for (let i = 0; i < 3; i++) {
        mock.timers.tick(EVERY);
        await settle();
        for (const request of requests) request.finish();
        await settle();
      }
      return (requests.length - before) / 3;
    },
  };
}

describe("now-playing poll", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
  afterEach(() => mock.timers.reset());

  test("the next request waits for the last one to finish", async () => {
    const h = harness();
    void h.poll.restart();
    mock.timers.tick(EVERY * 2);
    await settle();
    assert.equal(h.requests.length, 1);
    await h.finish();
    assert.equal(await h.requestsPerInterval(), 1);
  });

  test("restarts during a request leave one loop and one open request", async () => {
    const h = harness();
    void h.poll.restart();
    void h.poll.restart();
    await settle();
    void h.poll.restart();
    await settle();
    assert.deepEqual(h.requests.map((request) => request.signal.aborted), [true, true, false]);
    await h.finish();
    assert.equal(await h.requestsPerInterval(), 1);
  });

  test("a restart between requests replaces the queued one", async () => {
    const h = harness();
    void h.poll.restart();
    await h.finish();
    void h.poll.restart();
    await h.finish();
    assert.equal(await h.requestsPerInterval(), 1);
  });

  test("hiding and showing the page during a request leaves one loop", async () => {
    const h = harness();
    void h.poll.restart();
    h.page.hidden = true;
    h.poll.stop();
    h.page.hidden = false;
    void h.poll.restart();
    await settle();
    await h.finish();
    assert.equal(await h.requestsPerInterval(), 1);
  });

  test("a refresh made while hidden does not start a loop", async () => {
    const h = harness();
    h.page.hidden = true;
    void h.poll.restart();
    await h.finish();
    assert.equal(await h.requestsPerInterval(), 0);
  });

  test("nothing is requested after stopping, with a request open or queued", async () => {
    const open = harness();
    void open.poll.restart();
    open.poll.stop();
    await settle();
    assert.equal(await open.requestsPerInterval(), 0);

    const queued = harness();
    void queued.poll.restart();
    await queued.finish();
    queued.poll.stop();
    assert.equal(await queued.requestsPerInterval(), 0);
  });
});
