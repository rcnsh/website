import type { APIRoute } from "astro";
import { writePostFile } from "@/lib/blog-repo";
import { privateJson } from "@/lib/http";
import { requireOwner } from "@/lib/owner";
import { isSlug, slugProblem } from "@/lib/post-slug";
import { postInput, serialisePost } from "@/lib/post-source";
import { writeFailure } from "@/lib/post-write-error";

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies, url, locals }) => {
  const refused = await requireOwner({ request, cookies, url, locals }, { refuse: "forbidden", sameOrigin: true });
  if (refused) return refused;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return privateJson({ error: "Expected JSON" }, 400);
  }

  const { slug, sha, ...rest } = (body ?? {}) as { slug?: unknown; sha?: unknown };
  if (!isSlug(slug)) return privateJson({ error: slugProblem(slug) }, 400);
  if (sha !== null && typeof sha !== "string") return privateJson({ error: "Bad sha" }, 400);

  const parsed = postInput.safeParse(rest);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return privateJson({ error: `${issue?.path.join(".") || "post"}: ${issue?.message ?? "invalid"}` }, 400);
  }

  const message = `chore(blog): ${sha ? "update" : "add"} ${slug}`;

  try {
    const result = await writePostFile(slug, serialisePost(parsed.data), sha, message);
    return privateJson(result);
  } catch (error) {
    const { status, message } = writeFailure(error, Boolean(sha));
    if (status !== 409) console.error("[blog] commit failed", slug, error);
    return privateJson({ error: message }, status);
  }
};
