export function createPoll({
  load,
  hidden,
  everyMs,
}: {
  load: (signal: AbortSignal) => Promise<void>;
  hidden: () => boolean;
  everyMs: number;
}) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let current: AbortController | undefined;

  const stop = () => {
    clearTimeout(timer);
    current?.abort();
  };

  const restart = async () => {
    stop();
    current = new AbortController();
    const { signal } = current;
    await load(signal);
    if (!signal.aborted && !hidden()) timer = setTimeout(restart, everyMs);
  };

  return { restart, stop };
}
