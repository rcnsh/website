const SLUG = /^_?[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED = new Set(["edit"]);

export const SLUG_MAX = 80;

export function slugProblem(value: unknown): string | null {
  if (typeof value !== "string" || !SLUG.test(value)) return "Slugs are lowercase letters, digits and single hyphens";
  if (value.length > SLUG_MAX) return `Slugs are at most ${SLUG_MAX} characters`;
  if (RESERVED.has(value)) return `“${value}” is reserved for the editor`;
  return null;
}

export const isSlug = (value: unknown): value is string => slugProblem(value) === null;

export function slugify(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/, "");
}
