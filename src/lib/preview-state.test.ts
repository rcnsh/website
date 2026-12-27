import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { audioDuration, previewStored } from "./preview-state.ts";
import { thumbSet } from "./thumbs.ts";

describe("stored previews", () => {
  test("a video needs its poster and a whole strip", () => {
    assert.equal(previewStored(thumbSet(["poster.webp", "strip.webp", "strip.json"])), true);
    assert.equal(previewStored(thumbSet(["poster.webp", "strip.webp"])), false);
    assert.equal(previewStored(thumbSet(["poster.webp"])), false);
    assert.equal(previewStored(thumbSet([])), false);
  });

  test("peaks alone are enough, so an audio-only .webm is not drawn again on every backfill", () => {
    assert.equal(previewStored(thumbSet(["peaks.json"])), true);
  });
});

describe("audio duration", () => {
  test("the player's own duration wins once it is known", () => {
    assert.equal(audioDuration(8.0065, null, undefined), 8.0065);
    assert.equal(audioDuration(8.0065, 8, 7.9), 8.0065);
  });

  test("a file with no duration in its metadata takes the one measured with its peaks", () => {
    assert.equal(audioDuration(0, null, 8), 8);
    assert.equal(audioDuration(0, 12, 8), 12);
  });

  test("nothing known yet is zero", () => {
    assert.equal(audioDuration(0, null, undefined), 0);
  });
});
