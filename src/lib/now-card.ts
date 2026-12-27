import type { NowPlaying } from "./spotify-reads.ts";

export type Theme = "light" | "dark";

export type NowLine =
  | { state: "playing"; title: string; artists: string }
  | { state: "repeat"; title: string; artists: string | null }
  | { state: "none" }
  | { state: "unknown" };

export type NowSnapshot = {
  live: { title: string; artists: string; endsAt: number } | null;
  fallback: NowLine;
};

export function takeSnapshot(
  current: PromiseSettledResult<NowPlaying>,
  fallback: PromiseSettledResult<NowLine>,
  now: number,
): NowSnapshot {
  const playing = current.status === "fulfilled" && current.value.isPlaying ? current.value : null;
  if (!playing && fallback.status === "rejected") throw fallback.reason;
  return {
    live: playing && {
      title: playing.title,
      artists: playing.artists,
      endsAt: now + Math.max(playing.durationMs - playing.progressMs, 0),
    },
    fallback: fallback.status === "fulfilled" ? fallback.value : { state: "unknown" },
  };
}

export function pickLine(snapshot: NowSnapshot, now: number): NowLine {
  const { live, fallback } = snapshot;
  return live && now < live.endsAt
    ? { state: "playing", title: live.title, artists: live.artists }
    : fallback;
}

const COLOURS: Record<Theme, { fg: string; muted: string }> = {
  light: { fg: "#1f2328", muted: "#59636e" },
  dark: { fg: "#f0f6fc", muted: "#9198a1" },
};

const SPOTIFY_GREEN = "#1db954";
const FONT_SIZE = 14;
const HEIGHT = 22;
const CHAR_WIDTH = 8;
const WIDE_CHAR_WIDTH = 15;
const MAX_FIELD = 48;

const escapeXml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const clip = (s: string) => {
  const chars = [...s];
  return chars.length > MAX_FIELD ? `${chars.slice(0, MAX_FIELD - 1).join("")}…` : s;
};

const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}\p{Extended_Pictographic}]/u;

const textWidth = (s: string) =>
  [...s].reduce((sum, char) => sum + (WIDE.test(char) ? WIDE_CHAR_WIDTH : CHAR_WIDTH), 0);

function segments(line: NowLine): { text: string; strong?: boolean }[] {
  switch (line.state) {
    case "playing":
      return [
        { text: "listening now: " },
        { text: clip(line.title), strong: true },
        { text: " by " },
        { text: clip(line.artists), strong: true },
      ];
    case "repeat":
      return [
        { text: "on repeat: " },
        { text: clip(line.title), strong: true },
        ...(line.artists ? [{ text: " by " }, { text: clip(line.artists), strong: true }] : []),
        { text: " (last 7 days)" },
      ];
    case "none":
      return [{ text: "nothing played in the last 7 days" }];
    case "unknown":
      return [{ text: "couldn't reach Spotify just now" }];
  }
}

export function renderNowCard(line: NowLine, theme: Theme): string {
  const { fg, muted } = COLOURS[theme];
  const parts = segments(line);
  const dot = line.state === "playing";
  const textX = dot ? 16 : 0;
  const text = parts.map((p) => p.text).join("");
  const width = textX + textWidth(text);

  const spans = parts
    .map((p) => `<tspan fill="${p.strong ? fg : muted}">${escapeXml(p.text)}</tspan>`)
    .join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${HEIGHT}" viewBox="0 0 ${width} ${HEIGHT}" role="img">`,
    `<title>${escapeXml(text)}</title>`,
    dot
      ? `<circle cx="5" cy="${HEIGHT / 2}" r="4" fill="${SPOTIFY_GREEN}"><animate attributeName="opacity" values="1;0.35;1" dur="2s" repeatCount="indefinite"/></circle>`
      : "",
    `<text x="${textX}" y="${HEIGHT / 2}" dominant-baseline="central" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif" font-size="${FONT_SIZE}">${spans}</text>`,
    "</svg>",
  ].join("");
}
