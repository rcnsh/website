export const COVER_EVENT = "lattice:cover";

export type Cover = {
  image: string;
};

let cover: Cover | null = null;
let pinned = false;

export function currentCover(): Cover | null {
  return cover;
}

export function publishCover(next: Cover | null): void {
  if (import.meta.env.DEV && pinned) return;
  if (next?.image === cover?.image) return;
  cover = next;
  document.dispatchEvent(new CustomEvent(COVER_EVENT));
}

export function pinCover(image: string): void {
  publishCover({ image });
  pinned = true;
}
