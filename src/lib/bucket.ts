import { env } from "cloudflare:workers";
import { cached } from "@/lib/cache";
import { loadRules } from "@/lib/visibility";
import { createBucket } from "./bucket-view.ts";

export type { PublicSummary } from "./bucket-view.ts";

const TREE_CACHE_KEY = "files:tree:1";

const TREE_FRESH_SECONDS = 300;

export const bucket = createBucket({
  list: (options) => env.BUCKET.list(options),
  cacheTree: (load) => cached(TREE_CACHE_KEY, TREE_FRESH_SECONDS, load, { maxStaleSeconds: 60 * 60 * 24 }),
  rules: loadRules,
});
