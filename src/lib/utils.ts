export { clsx as cn } from "clsx";

const UNITS = ["B", "KB", "MB", "GB", "TB"];

export function formatBytes(bytes: number): string {
  let value = bytes;
  let i = 0;
  while (Math.round(value) >= 1024 && i < UNITS.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${value.toFixed(value < 10 && i > 0 ? 1 : 0)} ${UNITS[i]}`;
}

export function formatDate(input: string | Date): string {
  const date = typeof input === "string" ? new Date(input) : input;
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

const RELATIVE_STEPS: [limit: number, div: number, unit: Intl.RelativeTimeFormatUnit][] =
  [
    [60, 1, "second"],
    [3600, 60, "minute"],
    [86400, 3600, "hour"],
    [604800, 86400, "day"],
    [2629800, 604800, "week"],
    [31557600, 2629800, "month"],
    [Infinity, 31557600, "year"],
  ];

export function relativeTime(input: string | Date): string {
  const date = typeof input === "string" ? new Date(input) : input;
  const seconds = (date.getTime() - Date.now()) / 1000;
  const formatter = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" });

  for (const [limit, div, unit] of RELATIVE_STEPS) {
    const value = Math.round(seconds / div);
    if (Math.abs(value) * div < limit) return formatter.format(value, unit);
  }
  return String(date);
}

const WORDS_PER_MINUTE = 200;

export function wordCount(body = ""): number {
  const prose = body.replace(/```[\s\S]*?```/g, " ").replace(/`[^`]*`/g, " ");
  return prose.split(/\s+/).filter(Boolean).length;
}

export function readingTime(body = ""): number {
  return Math.max(1, Math.round(wordCount(body) / WORDS_PER_MINUTE));
}

export function fileKind(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "gif", "webp", "avif", "svg", "bmp", "ico"].includes(ext))
    return "image" as const;
  if (["mp4", "mkv", "mov", "webm", "avi", "m4v"].includes(ext)) return "video" as const;
  if (["mp3", "flac", "wav", "ogg", "m4a", "opus"].includes(ext)) return "audio" as const;
  if (["zip", "tar", "gz", "xz", "7z", "rar", "bz2", "zst"].includes(ext))
    return "archive" as const;
  if (["pdf", "doc", "docx", "odt", "epub"].includes(ext)) return "doc" as const;
  if (
    ["ts", "tsx", "js", "jsx", "py", "rs", "go", "c", "h", "cpp", "sh", "json", "yml", "yaml", "toml", "lua", "java"].includes(ext)
  )
    return "code" as const;
  if (["txt", "md", "log", "csv"].includes(ext)) return "text" as const;
  return "file" as const;
}
