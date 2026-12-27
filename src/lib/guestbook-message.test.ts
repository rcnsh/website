import { test } from "node:test";
import assert from "node:assert/strict";
import { messageFrom } from "./guestbook-message.ts";

async function posted(message: string): Promise<FormData> {
  const body = new FormData();
  body.set("message", message);
  return new Request("https://rcn.sh/api/guestbook/sign", { method: "POST", body }).formData();
}

test("line breaks keep the length the form counted", async () => {
  const typed = `${"a".repeat(100)}\n${"b".repeat(99)}`;
  assert.equal(messageFrom(await posted(typed)), typed);
});

test("surrounding whitespace is trimmed and a missing message is empty", async () => {
  assert.equal(messageFrom(await posted("\n hi \n")), "hi");
  assert.equal(messageFrom(new FormData()), "");
});
