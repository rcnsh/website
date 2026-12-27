import { test } from "node:test";
import assert from "node:assert/strict";
import { MissingTokenError, PostWriteError, writeFailure } from "./post-write-error.ts";

test("a stale sha and an existing slug are conflicts", () => {
  for (const status of [409, 422]) {
    assert.equal(writeFailure(new PostWriteError(status), true).status, 409);
    assert.match(writeFailure(new PostWriteError(status), true).message, /changed on GitHub/);
    assert.match(writeFailure(new PostWriteError(status), false).message, /already exists/);
  }
});

test("only a refusal or a missing token blames the token", () => {
  for (const error of [new PostWriteError(401), new PostWriteError(404), new MissingTokenError()]) {
    assert.match(writeFailure(error, true).message, /BLOG_REPO_TOKEN/);
  }
});

test("a timeout, a lost connection and a 5xx say the commit may have landed", () => {
  const unanswered = [
    new DOMException("timed out", "TimeoutError"),
    new TypeError("fetch failed"),
    new PostWriteError(503),
  ];
  for (const error of unanswered) {
    const { status, message } = writeFailure(error, true);
    assert.equal(status, 502);
    assert.match(message, /may have landed/);
    assert.doesNotMatch(message, /BLOG_REPO_TOKEN/);
  }
});
