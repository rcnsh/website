import { test } from "node:test";
import assert from "node:assert/strict";
import { WORLD_SHAPES } from "./world.ts";

test("countries split by the antimeridian are marked on one of their own islands", () => {
  const at = (code: string) => {
    const { cx, cy } = WORLD_SHAPES.find((shape) => shape.code === code)!;
    return [cx, cy];
  };
  assert.deepEqual(at("KI"), [49.2, 193.4]);
  assert.deepEqual(at("FJ"), [808.8, 253.7]);
});
