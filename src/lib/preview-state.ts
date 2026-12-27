import type { ThumbSet } from "./thumbs.ts";

export function previewStored({ poster, strip, peaks }: ThumbSet): boolean {
  return peaks || (poster && strip);
}

export function audioDuration(player: number, meta: number | null, peaks: number | undefined): number {
  return player || meta || peaks || 0;
}
