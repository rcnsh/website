import { test } from "node:test";
import assert from "node:assert/strict";
import {
  noStore,
  privateNoStore,
  serverIslands,
  staticAssets,
  uncachedError,
} from "./cache-policy.ts";

test("the named policies", () => {
  assert.equal(noStore, "no-store");
  assert.equal(uncachedError, "no-store");
  assert.equal(privateNoStore, "private, no-store");
  assert.equal(serverIslands, "public, max-age=60, s-maxage=300, stale-while-revalidate=3600");
  assert.equal(staticAssets, "public, max-age=0, s-maxage=600");
});
