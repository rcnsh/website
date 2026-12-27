import type { RecentTrack, Track } from "./spotify-reads.ts";

export type NowPlayingPayload =
  | (Track & { state: "playing"; progressMs: number; durationMs: number })
  | (RecentTrack & { state: "recent" })
  | { state: "idle" }
  | { state: "error" };

export const CACHE_SECONDS = 10;

export const END_RETRY_MS = 3_000;
export const END_RETRIES = 8;

export const AWAY_AFTER_MS = 30 * 60_000;
