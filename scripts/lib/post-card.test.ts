import assert from "node:assert/strict";
import { test } from "node:test";
import { postCard } from "./post-card.ts";

const post = (words: number, extra = "") =>
  `---\ntitle: A post\ndescription: ${"word ".repeat(20)}\npubDate: 2026-10-10\n${extra}---\n\n${"word ".repeat(words)}\n`;

test("a card's reading time counts the body, not the frontmatter", () => {
  assert.deepEqual(postCard(post(290))?.meta, ["10 Oct 2026", "1 min read"]);
  assert.deepEqual(postCard(post(310))?.meta, ["10 Oct 2026", "2 min read"]);
});

test("a draft gets no card", () => {
  assert.equal(postCard(post(10, "draft: true\n")), null);
});
