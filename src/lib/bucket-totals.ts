import { folderStats } from "./files-nav.ts";
import type { R2Tree } from "./r2";

export type BucketTotals = { objects: number; bytes: number; lastUploaded: number | null };

export function bucketTotals(tree: R2Tree): BucketTotals {
  const { objects, bytes, latest } = folderStats(tree)[""] ?? { objects: 0, bytes: 0, latest: 0 };
  return { objects, bytes, lastUploaded: latest || null };
}

export type HiddenTotals = { objects: number; bytes: number };

export function hiddenTotals(full: R2Tree, visible: R2Tree): HiddenTotals {
  const all = bucketTotals(full);
  const seen = bucketTotals(visible);
  return { objects: all.objects - seen.objects, bytes: all.bytes - seen.bytes };
}
