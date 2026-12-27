import assert from "node:assert/strict";
import { test } from "node:test";
import { paletteFrom } from "./palette.ts";

test("paletteFrom picks a token without matching a longer name", () => {
  const sample = ":root{--color-line-strong: #111111;\n  --color-line: #ABCDEF;}";
  assert.deepEqual(paletteFrom(sample, { line: "line" }), { line: "#abcdef" });
});

test("paletteFrom throws on a missing token", () => {
  assert.throws(
    () => paletteFrom(":root{}", { gone: "no-such-token" }),
    /--color-no-such-token/,
  );
});
