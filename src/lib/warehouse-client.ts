import type { z } from "zod";
import { deadline } from "./upstream.ts";

type WarehouseEnv = {
  MUSIC_WAREHOUSE_URL?: string;
  MUSIC_WAREHOUSE_TOKEN?: string;
};

type Cache = <T>(
  key: string,
  freshForSeconds: number,
  loader: () => Promise<T>,
  options?: { maxStaleSeconds?: number },
) => Promise<T>;

type ReadCache = {
  key: string;
  freshForSeconds: number;
  maxStaleSeconds?: number;
};

export type Read<T> = {
  path: string;
  schema: z.ZodType<T>;
  cache?: ReadCache;
};

export class WarehouseShapeError extends Error {
  constructor(path: string, cause: z.ZodError) {
    super(`warehouse ${path} returned an unexpected shape: ${cause.message}`);
  }
}

export function createWarehouse({
  env,
  fetch,
  cache,
}: {
  env: WarehouseEnv;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  cache: Cache;
}) {
  async function load<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    const { MUSIC_WAREHOUSE_URL: base, MUSIC_WAREHOUSE_TOKEN: token } = env;
    if (!base || !token) throw new Error("music-warehouse is not configured.");

    const response = await fetch(`${base.replace(/\/$/, "")}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: deadline(),
    });
    if (!response.ok) {
      const detail = response.status === 503 ? " (warehouse needs re-authorisation)" : "";
      throw new Error(`music-warehouse ${path} failed: ${response.status}${detail}`);
    }

    const parsed = schema.safeParse(await response.json());
    if (!parsed.success) throw new WarehouseShapeError(path, parsed.error);
    return parsed.data;
  }

  return {
    read<T>({ path, schema, cache: policy }: Read<T>): Promise<T> {
      if (!policy) return load(path, schema);
      return cache(`warehouse:${policy.key}`, policy.freshForSeconds, () => load(path, schema), {
        maxStaleSeconds: policy.maxStaleSeconds,
      });
    },
  };
}
