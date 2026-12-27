import { parsePost } from "../../src/lib/post-source.ts";
import { formatDate, readingTime } from "../../src/lib/utils.ts";

export function postCard(source: string) {
  const { title, description, pubDate, draft, body } = parsePost(source);
  if (draft) return null;
  return { title, description, meta: [formatDate(new Date(pubDate)), `${readingTime(body)} min read`] };
}
