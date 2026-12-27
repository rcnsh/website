const REQUEST_TIMEOUT_MS = 6_000;

export function deadline(): AbortSignal {
  return AbortSignal.timeout(REQUEST_TIMEOUT_MS);
}

export function ensureOk(response: Response, what: string): void {
  if (!response.ok) {
    throw new Error(`${what} responded ${response.status} ${response.statusText}`);
  }
}

export function githubHeaders(token?: string): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    "User-Agent": "rcn.sh",
    "X-GitHub-Api-Version": "2022-11-28",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}
