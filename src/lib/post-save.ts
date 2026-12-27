import type { PostInput } from "./post-source";

export type EditedPost = PostInput & { slug: string; sha: string | null };

export function afterSave(current: EditedPost, sent: EditedPost, committed: EditedPost): EditedPost {
  return current === sent ? committed : { ...current, slug: committed.slug, sha: committed.sha };
}
