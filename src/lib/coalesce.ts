const inFlight = new Map<string, Promise<unknown>>();

export function coalesce<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;

  const run: Promise<T> = loader().finally(() => {
    if (inFlight.get(key) === run) inFlight.delete(key);
  });

  inFlight.set(key, run);
  return run;
}

export function forget(key: string): void {
  inFlight.delete(key);
}
