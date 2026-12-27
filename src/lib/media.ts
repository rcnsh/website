import { cached, invalidate } from "@/lib/cache";
import { sha256Hex } from "@/lib/hash";
import { bucketSource, ReadBudgetExceeded, readMediaMeta, type MediaMeta } from "@/lib/media-meta";
import {
  SOURCE_UPLOADED_FIELD,
  THUMB_KINDS,
  thumbSet,
  type ThumbKind,
  type ThumbSet,
} from "@/lib/thumbs";
import { THUMBS_PREFIX } from "../../shared/bucket-keys.ts";

const META_FRESH_SECONDS = 60 * 60 * 24 * 365;

const THUMBS_FRESH_SECONDS = 60 * 60;

export function uploadedSeconds(object: { uploaded: Date }): number {
  return Math.floor(object.uploaded.getTime() / 1000);
}

async function digest(key: string): Promise<string> {
  return (await sha256Hex(key)).slice(0, 32);
}

export async function cachedMediaMeta(
  bucket: R2Bucket,
  key: string,
  object: { size: number; uploaded: Date },
): Promise<MediaMeta> {
  const cacheKey = `files:meta:2:${await digest(key)}:${uploadedSeconds(object)}`;

  return cached(
    cacheKey,
    META_FRESH_SECONDS,
    async () => {
      try {
        return await readMediaMeta(bucketSource(bucket, key, object.size));
      } catch (error) {
        if (error instanceof ReadBudgetExceeded) {
          console.warn(`[files] ${key} is too costly to index`, error.message);
          return { supported: false } as const;
        }
        throw error;
      }
    },
    { maxStaleSeconds: META_FRESH_SECONDS * 2 },
  );
}

function thumbsCacheKey(hash: string, uploaded: number): string {
  return `files:thumbs:1:${hash}:${uploaded}`;
}

export async function cachedThumbs(
  bucket: R2Bucket,
  key: string,
  uploaded: number,
): Promise<ThumbSet> {
  return cached(
    thumbsCacheKey(await digest(key), uploaded),
    THUMBS_FRESH_SECONDS,
    async () => {
      const prefix = `${THUMBS_PREFIX}${key}.`;
      const listing = await bucket.list({
        prefix,
        include: ["customMetadata"],
        limit: 50,
      });
      return thumbSet(
        listing.objects
          .filter((o) => o.customMetadata?.[SOURCE_UPLOADED_FIELD] === String(uploaded))
          .map((o) => o.key.slice(prefix.length)),
      );
    },
  );
}

export async function forgetThumbs(key: string, uploaded: number): Promise<void> {
  await invalidate(thumbsCacheKey(await digest(key), uploaded));
}

const KINDS = Object.keys(THUMB_KINDS) as ThumbKind[];

export type FolderThumbs = Record<string, { uploaded: number; kinds: ThumbKind[] }>;

export async function folderThumbs(bucket: R2Bucket, prefix: string): Promise<FolderThumbs> {
  const base = `${THUMBS_PREFIX}${prefix}`;
  const result: FolderThumbs = {};

  let cursor: string | undefined;
  for (let page = 0; page < 10; page++) {
    const listing = await bucket.list({
      prefix: base,
      delimiter: "/",
      include: ["customMetadata"],
      limit: 1000,
      cursor,
    });

    for (const object of listing.objects) {
      const rest = object.key.slice(base.length);
      const kind = KINDS.find((k) => rest.endsWith(`.${k}`));
      const uploaded = Number(object.customMetadata?.[SOURCE_UPLOADED_FIELD]);
      if (!kind || !Number.isFinite(uploaded)) continue;

      const name = rest.slice(0, -(kind.length + 1));
      const entry = result[name];
      if (!entry || uploaded > entry.uploaded) {
        result[name] = { uploaded, kinds: [kind] };
      } else if (uploaded === entry.uploaded) {
        entry.kinds.push(kind);
      }
    }

    if (!listing.truncated) break;
    cursor = listing.cursor;
  }

  return result;
}
