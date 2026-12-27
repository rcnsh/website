import { z } from "zod";
import { warehouse } from "./warehouse";

const share = z.number().min(0).max(1);
const month = z.string().regex(/^\d{4}-\d{2}$/);

const streakSchema = z.object({
  days: z.number().int().nullable(),
  weeks: z.number().int(),
  from: month,
  to: month,
  running: z.boolean(),
});

const streakSetSchema = z.object({
  threshold: z.number().int(),
  current_weeks: z.number().int(),
  longest: streakSchema.nullable(),
  top: z.array(streakSchema),
  active_share: share,
});

const eraRhythmSchema = z.object({
  key: z.string(),
  label: z.string(),
  from: month,
  to: month.nullable(),
  hour_share: z.array(share).length(24).nullable(),
  grid: z.array(z.array(share).length(24)).length(7).nullable(),
  hours_available_from: month.nullable(),
});

const rhythmSchema = z.object({
  range: z.object({ from: month }),
  streaks: z.array(streakSetSchema),
  eras: z.array(eraRhythmSchema),
  years: z.array(
    z.object({
      year: z.string(),
      partial: z.boolean(),
      streaks: z.array(streakSetSchema),
      eras: z.array(eraRhythmSchema),
    }),
  ),
});

const repeatSchema = z.object({
  window_days: z.number().int(),
  tracks: z.array(
    z.object({
      track_id: z.string(),
      name: z.string(),
      artists: z.string(),
      image: z.string().nullable(),
      plays: z.number().int(),
      days: z.number().int(),
      daily: z.array(z.number().int()),
    }),
  ),
  albums: z.array(
    z.object({
      name: z.string(),
      image: z.string().nullable(),
      tracks_on_repeat: z.number().int(),
      plays: z.number().int(),
    }),
  ),
});

const albumSchema = z.object({
  name: z.string(),
  artist: z.string(),
  image: z.string().nullable(),
  plays: z.number().int(),
  songs: z.number().int(),
  from: month,
  to: month,
});

const albumsSchema = z.object({
  min_songs: z.number().int(),
  albums: z.array(albumSchema),
  years: z.array(z.object({ year: z.string(), partial: z.boolean(), albums: z.array(albumSchema) })),
});

const periodSchema = z.object({
  period: z.string(),
  partial: z.boolean(),
  plays: z.number().int(),
  artists: z.array(z.object({ name: z.string(), share })),
  tracks: z.array(
    z.object({
      track_id: z.string().nullish(),
      name: z.string(),
      artist: z.string(),
      plays: z.number().int(),
      image: z.string().nullable(),
    }),
  ),
});

const topSchema = z.object({
  quarters: z.array(periodSchema),
  years: z.array(periodSchema),
  leaders: z.array(z.object({ name: z.string(), share: z.array(share) })),
});

const shift = z.object({ artist: z.string(), before: share, after: share });

const erasSchema = z.object({
  move_month: month.nullable(),
  latest: z.object({ from: month, to: month }).nullable(),
  before: z.object({ from: month, to: month }).nullable(),
  ready: z.boolean(),
  risers: z.array(shift),
  fallers: z.array(shift),
});

export type StreakSet = z.infer<typeof streakSetSchema>;
export type EraRhythm = z.infer<typeof eraRhythmSchema>;

export async function islandData<T>(label: string, load: Promise<T>): Promise<T | null> {
  try {
    return await load;
  } catch (error) {
    console.error(`${label} island failed`, error);
    return null;
  }
}

const load = <T>(name: string, schema: z.ZodType<T>, freshForSeconds: number, maxStaleSeconds: number) =>
  warehouse.read({ path: `/api/stats/${name}`, schema, cache: { key: `stats:v2:${name}`, freshForSeconds, maxStaleSeconds } });

const HOUR = 60 * 60;
const DAY = 24 * HOUR;

export const getRhythm = () => load("rhythm", rhythmSchema, HOUR, 14 * DAY);
export const getOnRepeat = () => load("on-repeat", repeatSchema, 30 * 60, DAY);
export const getTopAlbums = () => load("albums", albumsSchema, 6 * HOUR, 14 * DAY);
export const getTopOverTime = () => load("top-over-time", topSchema, 6 * HOUR, 14 * DAY);
export const getEras = () => load("eras", erasSchema, 6 * HOUR, 30 * DAY);
