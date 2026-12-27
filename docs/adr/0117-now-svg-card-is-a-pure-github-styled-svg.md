# 0117. /now.svg is a pure, GitHub-styled one-line SVG

`/now.svg` is a one-line listening card embedded by the GitHub profile README. It is rendered by `src/lib/now-card.ts` (`renderNowCard`, `pickLine`), a pure module with no Workers runtime dependency, so it is tested under `node --test`.

The card uses GitHub's own text colours (`COLOURS`: light `#1f2328` / `#59636e`, dark `#f0f6fc` / `#9198a1`) so the line reads as part of the README it sits in.

An SVG cannot measure its own text, so the width is estimated per code point at a 14px font (`FONT_SIZE`): `WIDE_CHAR_WIDTH` = 15px for full-width characters and emoji, `CHAR_WIDTH` = 8px for the rest. Both are wider than the average glyph of their kind, so the box normally over-fits; a long all-caps title can still run slightly over. Titles and artists are clipped to `MAX_FIELD` (48) code points.
