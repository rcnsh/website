import { coalesce, forget } from "./coalesce.ts";

type Entry<T> = { v: T; t: number };

export type CacheStore = {
  get(key: string, type: "json"): Promise<unknown>;
  put(key: string, value: string, options: { expirationTtl: number }): Promise<void>;
  delete(key: string): Promise<void>;
};

export type CacheDeps = {
  store: () => CacheStore | undefined;
  now: () => number;
  waitUntil: (promise: Promise<unknown>) => void;
};

export const STALE_GRACE_SECONDS = 60 * 60 * 24 * 30;

type CacheOptions = {
  maxStaleSeconds?: number;
};

function isEntry<T>(value: unknown): value is Entry<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    "v" in value &&
    "t" in value &&
    typeof (value as Entry<T>).t === "number"
  );
}

export function createCache({ store, now, waitUntil }: CacheDeps) {
  const generations = new Map<string, number>();

  async function cached<T>(
    key: string,
    freshForSeconds: number,
    loader: () => Promise<T>,
    { maxStaleSeconds = STALE_GRACE_SECONDS }: CacheOptions = {},
  ): Promise<T> {
    const kv = store();
    if (!kv) return coalesce(key, loader);

    const load = async (): Promise<T> => {
      const generation = generations.get(key);
      const superseded = () => generations.get(key) !== generation;

      const value = await coalesce(key, loader);
      if (superseded()) return value;
      try {
        await kv.put(key, JSON.stringify({ v: value, t: now() } satisfies Entry<T>), {
          expirationTtl: freshForSeconds + STALE_GRACE_SECONDS,
        });
        if (superseded()) await kv.delete(key);
      } catch {
      }
      return value;
    };

    let hit: unknown = null;
    try {
      hit = await kv.get(key, "json");
    } catch {
    }

    if (isEntry<T>(hit)) {
      const age = now() - hit.t;

      if (age >= maxStaleSeconds * 1000) {
        try {
          return await load();
        } catch (error) {
          console.error(`[cache] refresh of expired ${key} failed, serving stale`, error);
          return hit.v;
        }
      }

      if (age >= freshForSeconds * 1000) {
        const refresh = load().catch((error) => {
          console.error(`[cache] background refresh failed for ${key}`, error);
        });

        try {
          waitUntil(refresh);
        } catch {
        }
      }

      return hit.v;
    }

    return load();
  }

  async function invalidate(...keys: string[]): Promise<void> {
    for (const key of keys) {
      generations.set(key, (generations.get(key) ?? 0) + 1);
      forget(key);
    }

    const kv = store();
    if (!kv) return;

    await Promise.all(
      keys.map(async (key) => {
        try {
          await kv.delete(key);
        } catch (error) {
          console.error(`[cache] invalidation of ${key} failed`, error);
        }
      }),
    );
  }

  return { cached, invalidate };
}
