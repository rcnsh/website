import { env } from "cloudflare:workers";
import { noStore } from "../../shared/cache-policy.ts";
import { overBudget, RETRY_AFTER_SECONDS } from "../../shared/rate-limit.ts";

type Bucket = "SCAN_BUDGET" | "AUTH_BUDGET" | "API_BUDGET" | "DOWNLOAD_BUDGET";

function bucketFor(pathname: string): Bucket {
  if (pathname === "/api/files/download") return "DOWNLOAD_BUDGET";
  if (pathname === "/api/files/meta" || pathname === "/api/files/thumbs") return "API_BUDGET";
  if (pathname.startsWith("/api/files/")) return "SCAN_BUDGET";
  if (pathname.startsWith("/_server-islands/FilesRoot")) return "SCAN_BUDGET";
  if (pathname.startsWith("/api/auth/")) return "AUTH_BUDGET";
  return "API_BUDGET";
}

export async function throttle(
  request: Request,
  pathname: string,
): Promise<Response | null> {
  if (!(await overBudget(request, () => env[bucketFor(pathname)]))) return null;

  return new Response("Too many requests", {
    status: 429,
    headers: {
      "retry-after": String(RETRY_AFTER_SECONDS),
      "cache-control": noStore,
      "content-type": "text/plain; charset=utf-8",
    },
  });
}
