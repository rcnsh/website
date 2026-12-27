export const COVER_EVENT = "lattice:cover";

let cover: string | null = null;
let pinned = false;

export function currentCover(): string | null {
  return cover;
}

export function publishCover(next: string | null): void {
  if (import.meta.env.DEV && pinned) return;
  if (next === cover) return;
  cover = next;
  document.dispatchEvent(new CustomEvent(COVER_EVENT));
}

export function pinCover(image: string): void {
  publishCover(image);
  pinned = true;
}
