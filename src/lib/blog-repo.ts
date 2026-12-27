import { env } from "cloudflare:workers";
import { MissingTokenError, PostWriteError } from "./post-write-error";
import { deadline, ensureOk, githubHeaders } from "./upstream";

const REPO = "rcnsh/website";
const BRANCH = "main";
const DIR = "src/content/blog";
const API = `https://api.github.com/repos/${REPO}/contents/${DIR}`;

function headers(): HeadersInit {
  const token = env.BLOG_REPO_TOKEN;
  if (!token) {
    throw new MissingTokenError(
      "BLOG_REPO_TOKEN is not set. Add a fine-grained token with Contents: write on rcnsh/website to .dev.vars, or as a Worker secret.",
    );
  }

  return githubHeaders(token);
}

const fileUrl = (slug: string) => `${API}/${slug}.md`;

function decode(base64: string): string {
  const binary = atob(base64.replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

function encode(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export async function listPostSlugs(): Promise<string[]> {
  const response = await fetch(`${API}?ref=${BRANCH}`, { headers: headers(), signal: deadline() });
  ensureOk(response, "GitHub contents list");

  const entries = (await response.json()) as { name: string; type: string }[];
  return entries
    .filter((entry) => entry.type === "file" && entry.name.endsWith(".md"))
    .map((entry) => entry.name.slice(0, -3));
}

export async function readPostFile(slug: string): Promise<{ source: string; sha: string } | null> {
  const response = await fetch(`${fileUrl(slug)}?ref=${BRANCH}`, {
    headers: headers(),
    signal: deadline(),
  });
  if (response.status === 404) return null;
  ensureOk(response, "GitHub contents read");

  const file = (await response.json()) as { content: string; sha: string };
  return { source: decode(file.content), sha: file.sha };
}

export async function writePostFile(
  slug: string,
  source: string,
  sha: string | null,
  message: string,
): Promise<{ sha: string; commitUrl: string }> {
  const response = await fetch(fileUrl(slug), {
    method: "PUT",
    headers: { ...headers(), "Content-Type": "application/json" },
    body: JSON.stringify({ message, content: encode(source), branch: BRANCH, ...(sha ? { sha } : {}) }),
    signal: deadline(),
  });

  if (!response.ok) throw new PostWriteError(response.status);

  const result = (await response.json()) as {
    content: { sha: string };
    commit: { html_url: string };
  };
  return { sha: result.content.sha, commitUrl: result.commit.html_url };
}
