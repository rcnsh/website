import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { type OgCard, renderOgImage } from "../src/lib/og.ts";
import { postCard } from "./lib/post-card.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const POSTS_DIR = path.join(ROOT, "src/content/blog");
const SITE_JSON = path.join(ROOT, "src/content/site.json");
const OUT_DIR = path.join(ROOT, "public/og");

const LAYOUT_SOURCES = [
  path.join(ROOT, "src/lib/og.ts"),
  path.join(ROOT, "src/lib/palette.ts"),
  path.join(ROOT, "src/styles/global.css"),
  path.join(ROOT, "scripts/lib/post-card.ts"),
  fileURLToPath(import.meta.url),
];

type Card = OgCard & { id: string; changedAt: number };

async function mtime(file: string): Promise<number> {
  try {
    return (await stat(file)).mtimeMs;
  } catch {
    return 0;
  }
}

async function idsIn(dir: string, extension: string): Promise<string[]> {
  const files = await readdir(dir, { recursive: true }).catch(() => []);
  return files
    .filter((file) => file.endsWith(extension))
    .map((file) => file.slice(0, -extension.length));
}

async function readPost(id: string): Promise<Card | null> {
  const file = path.join(POSTS_DIR, `${id}.md`);
  const source = await readFile(file, "utf8");

  try {
    const card = postCard(source);
    return card && { ...card, id, changedAt: await mtime(file) };
  } catch (error) {
    console.warn(`[og] ${id}.md skipped: ${(error as Error).message}`);
    return null;
  }
}

async function readPages(): Promise<Card[]> {
  const site = JSON.parse(await readFile(SITE_JSON, "utf8")) as {
    nav: { href: string }[];
    pages: Record<string, { title: string; description: string }>;
  };
  const changedAt = await mtime(SITE_JSON);

  return site.nav
    .filter((entry) => entry.href !== "/")
    .flatMap(({ href }) => {
      const id = href.replace(/^\//, "");
      const page = site.pages[id];
      if (!page) return [];

      const { title, description } = page;
      return [{ id, changedAt, title, description, meta: [`rcn.sh${href}`] }];
    });
}

async function draw(folder: string, cards: Card[], layoutChangedAt: number): Promise<void> {
  const dir = path.join(OUT_DIR, folder);
  let drawn = 0;

  for (const { id, changedAt, ...card } of cards) {
    const out = path.join(dir, `${id}.png`);
    if ((await mtime(out)) > Math.max(changedAt, layoutChangedAt)) continue;

    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, await renderOgImage(card));
    drawn += 1;
    console.log(`[og] drew ${folder}/${id}.png`);
  }

  const current = new Set(cards.map((card) => card.id));
  for (const id of await idsIn(dir, ".png")) {
    if (current.has(id)) continue;
    await rm(path.join(dir, `${id}.png`));
    console.log(`[og] removed stale ${folder}/${id}.png`);
  }

  console.log(`[og] ${folder}: ${drawn} drawn, ${cards.length - drawn} already current`);
}

const layoutChangedAt = Math.max(...(await Promise.all(LAYOUT_SOURCES.map(mtime))));
const posts = await Promise.all((await idsIn(POSTS_DIR, ".md")).map(readPost));

await draw("pages", await readPages(), layoutChangedAt);
await draw("blog", posts.filter((post) => post !== null), layoutChangedAt);
