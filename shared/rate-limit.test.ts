import assert from "node:assert/strict";
import { test } from "node:test";
import { overBudget } from "./rate-limit.ts";

const from = (ip?: string) =>
  new Request("https://rcn.sh/api/files/meta", { headers: ip ? { "cf-connecting-ip": ip } : {} });

test("spends from the caller's address and refuses only when the limiter does", async () => {
  const keys: string[] = [];
  const answering = (success: boolean) => () => ({
    limit: async ({ key }: { key: string }) => {
      keys.push(key);
      return { success };
    },
  });
  assert.equal(await overBudget(from("1.2.3.4"), answering(true)), false);
  assert.equal(await overBudget(from("1.2.3.4"), answering(false)), true);
  assert.deepEqual(keys, ["1.2.3.4", "1.2.3.4"]);
});

test("never touches the binding without a caller address", async () => {
  assert.equal(await overBudget(from(), () => assert.fail("read the binding")), false);
});

test("allows the request when the limiter throws or is missing", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const failing = () => ({ limit: async () => Promise.reject(new Error("limiter down")) });
  const missing = () => undefined as never;
  assert.equal(await overBudget(from("1.2.3.4"), failing), false);
  assert.equal(await overBudget(from("1.2.3.4"), missing), false);
  assert.equal(logged.mock.callCount(), 2);
});
