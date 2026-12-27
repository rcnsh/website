type EdgeFade = { left: number; right: number };

const FADE = 32;

export function edgeFade(
  scrollLeft: number,
  scrollWidth: number,
  clientWidth: number,
): EdgeFade {
  const overflow = scrollWidth - clientWidth;

  if (overflow <= 1) return { left: 0, right: 0 };

  return {
    left: scrollLeft > 1 ? FADE : 0,
    right: scrollLeft < overflow - 1 ? FADE : 0,
  };
}
