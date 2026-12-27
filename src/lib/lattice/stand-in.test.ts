import assert from "node:assert/strict";
import { test } from "node:test";

import { BLANK, standIn } from "./stand-in.ts";

test("a cover stays up while the next track's cover loads", () => {
  assert.equal(standIn("cover", "cover:https://i.scdn.co/a"), "cover:https://i.scdn.co/a");
});

test("the mark stands in for a cover when none is showing", () => {
  for (const shown of ["mark", BLANK, "text:404", "svg:[data-world-map]:data"]) assert.equal(standIn("cover", shown), "mark");
});

test("a drawing keeps its earlier version up, and nothing else", () => {
  const asked = "svg:[data-world-map]";
  assert.equal(standIn(asked, `${asked}:old`), `${asked}:old`);
  for (const shown of ["mark", BLANK, "cover:https://i.scdn.co/a", "svg:[data-other]:old"]) assert.equal(standIn(asked, shown), BLANK);
});

test("text waiting for its font shows nothing", () => {
  assert.equal(standIn("text:404", "mark"), BLANK);
});
