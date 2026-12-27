import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { pickLine, renderNowCard, takeSnapshot } from "./now-card.ts";

describe("now card", () => {
  test("a live track gets the pulsing dot", () => {
    const svg = renderNowCard({ state: "playing", title: "Alright", artists: "Kendrick Lamar" }, "light");
    assert.match(svg, /<circle/);
    assert.match(svg, /listening now: Alright by Kendrick Lamar/);
  });

  test("the fallback has no dot and says its window", () => {
    const svg = renderNowCard({ state: "repeat", title: "Alright", artists: "Kendrick Lamar" }, "dark");
    assert.doesNotMatch(svg, /<circle/);
    assert.match(svg, /on repeat: Alright by Kendrick Lamar \(last 7 days\)/);
    assert.match(svg, /#f0f6fc/);
  });

  test("names are escaped, so a title can't break the markup", () => {
    const svg = renderNowCard({ state: "playing", title: "<b>&", artists: "\"x\"" }, "light");
    assert.match(svg, /&lt;b&gt;&amp;/);
    assert.doesNotMatch(svg, /<b>/);
  });

  test("long names are clipped", () => {
    const svg = renderNowCard({ state: "playing", title: "a".repeat(200), artists: "b" }, "light");
    assert.doesNotMatch(svg, /a{60}/);
    assert.match(svg, /…/);
  });

  test("clipping never splits a character", () => {
    const svg = renderNowCard({ state: "playing", title: `${"a".repeat(46)}🎵bcd`, artists: "b" }, "light");
    assert.ok(svg.isWellFormed());
    assert.match(svg, /a🎵…/);
  });

  test("full-width characters and emoji widen the card", () => {
    const width = (title: string, artists: string) =>
      Number(renderNowCard({ state: "playing", title, artists }, "light").match(/width="(\d+)"/)?.[1]);
    assert.equal(width("ab", "c"), 16 + 22 * 8);
    assert.ok(width("丸ノ内サディスティック", "椎名林檎") >= 339);
    assert.ok(width("あ".repeat(20), "漢".repeat(10)) >= 547);
    assert.equal(width("ー、🎵", "봄") - width("abc", "d"), 4 * 7);
  });

  test("a stored live track is shown only until it would have ended", () => {
    const snapshot = {
      live: { title: "Alright", artists: "Kendrick Lamar", endsAt: 1_000 },
      fallback: { state: "repeat" as const, title: "DNA.", artists: "Kendrick Lamar" },
    };
    assert.equal(pickLine(snapshot, 999).state, "playing");
    assert.deepEqual(pickLine(snapshot, 1_000), snapshot.fallback);
  });

  describe("snapshot", () => {
    const track = { title: "Alright", artists: "Kendrick Lamar", album: null, image: null, url: null };
    const live = { status: "fulfilled" as const, value: { isPlaying: true as const, ...track, progressMs: 40, durationMs: 100 } };
    const silent = { status: "fulfilled" as const, value: { isPlaying: false as const } };
    const failed = { status: "rejected" as const, reason: new Error("down") };
    const repeat = { status: "fulfilled" as const, value: { state: "repeat" as const, title: "DNA.", artists: null } };

    test("holds the live track until it ends, and the fallback line", () => {
      assert.deepEqual(takeSnapshot(live, repeat, 1_000), {
        live: { title: "Alright", artists: "Kendrick Lamar", endsAt: 1_060 },
        fallback: repeat.value,
      });
      assert.deepEqual(takeSnapshot(failed, repeat, 1_000), { live: null, fallback: repeat.value });
    });

    test("throws when on-repeat failed and nothing is playing, so the stored one is kept", () => {
      assert.throws(() => takeSnapshot(silent, failed, 0), /down/);
      assert.throws(() => takeSnapshot(failed, failed, 0), /down/);
    });

    test("a failed on-repeat read never reads as nothing played", () => {
      const { fallback } = takeSnapshot(live, failed, 0);
      assert.deepEqual(fallback, { state: "unknown" });
      assert.doesNotMatch(renderNowCard(fallback, "light"), /nothing played/);
    });
  });
});
