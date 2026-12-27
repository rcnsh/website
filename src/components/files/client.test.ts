import { test } from "node:test";
import assert from "node:assert/strict";
import { thumbUrl } from "./client.ts";

test("a re-uploaded file's thumb has its own URL, so the browser's old copy is not reused", () => {
  assert.equal(
    thumbUrl("https://upload.example", "video/clip 1.mp4", "poster.webp", 1700000000),
    "https://upload.example/.thumbs/video/clip%201.mp4.poster.webp?v=1700000000",
  );
});

test("a private file has no stored thumb", () => {
  assert.equal(thumbUrl("", "video/clip.mp4", "poster.webp", 1700000000), null);
});
