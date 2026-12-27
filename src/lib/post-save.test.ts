import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { afterSave, type EditedPost } from "./post-save.ts";

describe("after a save", () => {
  const sent: EditedPost = {
    slug: "foo",
    sha: null,
    title: "Foo",
    description: "d",
    pubDate: "2026-10-10",
    updatedDate: null,
    draft: true,
    body: "one two",
  };
  const committed = { ...sent, sha: "abc" };

  test("an untouched post is the committed one", () => {
    assert.equal(afterSave(sent, sent, committed), committed);
  });

  test("text typed during the save stays and is not the committed post", () => {
    const post = afterSave({ ...sent, body: "one two three" }, sent, committed);
    assert.notEqual(post, committed);
    assert.deepEqual(post, { ...sent, body: "one two three", sha: "abc" });
  });

  test("a title changed during the save keeps the committed file's slug", () => {
    const post = afterSave({ ...sent, title: "Foo bar", slug: "foo-bar" }, sent, committed);
    assert.deepEqual(post, { ...sent, title: "Foo bar", slug: "foo", sha: "abc" });
  });
});
