export type AttentionDeps = {
  target: EventTarget;
  now: () => number;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
};

export const ATTENTION_EVENTS = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart", "visibilitychange"];

const browser = (): AttentionDeps => ({
  target: document,
  now: Date.now,
  setTimer: (run, ms) => setTimeout(run, ms),
  clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
});

export function watchAttention(
  awayAfterMs: number,
  changed: (away: boolean) => void,
  signal: AbortSignal,
  { target, now, setTimer, clearTimer }: AttentionDeps = browser(),
) {
  let last = now();
  let away = false;
  let timer: unknown;

  const check = () => {
    const left = last + awayAfterMs - now();
    if (left > 0) {
      timer = setTimer(check, left);
      return;
    }
    away = true;
    changed(true);
  };

  const seen = () => {
    last = now();
    if (!away) return;
    away = false;
    timer = setTimer(check, awayAfterMs);
    changed(false);
  };

  timer = setTimer(check, awayAfterMs);
  for (const event of ATTENTION_EVENTS) target.addEventListener(event, seen, { signal, passive: true, capture: true });
  signal.addEventListener("abort", () => clearTimer(timer), { once: true });
}
