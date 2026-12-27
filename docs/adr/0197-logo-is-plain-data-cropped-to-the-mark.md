# 0197. The logo is plain data, with a viewBox cropped to the mark

`src/lib/logo.ts` holds the mark as plain data, with no `@/` imports and no Astro dependencies, because bare Node loads it through `scripts/generate-badge.ts`, which cannot resolve `@/` aliases. `public/favicon.svg` carries its own copy of the shapes: the favicon is fetched as a static file before any code runs, so it cannot be generated from this module at request time.

`LOGO_VIEWBOX` is cropped to the mark's real bounds, about 3.46:1 (`LOGO_ASPECT`), and `logoSvg` sizes the mark by height. With the full 1080 square the shapes are drawn on, a height would measure mostly empty canvas rather than the logo.
