export const BLANK = "blank";

export function standIn(asked: string, shown: string): string {
  if (shown.startsWith(`${asked}:`)) return shown;
  return asked === "cover" ? "mark" : BLANK;
}
