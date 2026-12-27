import { lastPlayed, nowPlaying, recentPlays, top, type TimeRange } from "./spotify-reads";
import { warehouse } from "./warehouse";

export type { Artist, TimeRange, Track } from "./spotify-reads";

export const getNowPlaying = () => warehouse.read(nowPlaying());

export const getLastPlayed = () => warehouse.read(lastPlayed());

export const getTop = (range: TimeRange) => warehouse.read(top(range, 12));

export const getRecentTracks = (limit: number) => warehouse.read(recentPlays(limit));
