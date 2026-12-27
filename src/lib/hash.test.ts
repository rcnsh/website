import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { sha256Hex } from "./hash.ts";

test("a hash is the full SHA-256 in lower-case hex, as session ids and cache keys store it", async () => {
  for (const text of ["", "music/a.mp3", "Björk/Jóga.flac"]) {
    assert.equal(await sha256Hex(text), createHash("sha256").update(text).digest("hex"));
  }
});
