import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { coalesce, forget } from "./coalesce.ts";

describe("single-flight", () => {
  test("different keys do not share a load", async () => {
    let calls = 0;
    const load = async () => {
      calls += 1;
      return calls;
    };

    await Promise.all([coalesce("one", load), coalesce("two", load)]);
    assert.equal(calls, 2);
  });

  test("a rejection does not poison the key", async () => {
    let calls = 0;
    const load = async () => {
      calls += 1;
      if (calls === 1) throw new Error("upstream down");
      return "recovered";
    };

    await assert.rejects(() => coalesce("flaky", load), /upstream down/);
    assert.equal(await coalesce("flaky", load), "recovered");
    assert.equal(calls, 2, "the second call must actually re-run the loader");
  });

  test("a forgotten load is not joined, and settling does not evict its successor", async () => {
    const old = Promise.withResolvers<string>();
    const next = Promise.withResolvers<string>();
    const first = coalesce("forgotten", () => old.promise);
    forget("forgotten");
    const second = coalesce("forgotten", () => next.promise);

    old.resolve("old");
    assert.equal(await first, "old");
    const third = coalesce("forgotten", async () => "a third load");
    next.resolve("new");
    assert.deepEqual(await Promise.all([second, third]), ["new", "new"]);
  });

  test("a settled load is not joined", async () => {
    await coalesce("settled", async () => "ok");
    await assert.rejects(
      () => coalesce("settled", async () => { throw new Error("x"); }),
      /x/,
    );
  });
});
