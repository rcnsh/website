import satori from "satori";
import sharp from "sharp";
import { LOGO_ASPECT, logoSvg } from "./logo.ts";
import { el, loadFonts } from "./og.ts";
import { loadPalette } from "./palette.ts";

export const BADGE_COLOR = loadPalette({
  base: "base",
  raised: "raised",
  line: "line",
  ink: "ink",
  inkDim: "ink-dim",
  brand: "brand",
});

export const BADGE_WIDTH = 88;
export const BADGE_HEIGHT = 31;

export async function renderBadge(scale: number): Promise<Buffer> {
  const px = (value: number) => value * scale;

  const markHeight = px(8);
  const mark = `data:image/svg+xml;base64,${Buffer.from(logoSvg(markHeight)).toString("base64")}`;

  const svg = await satori(
    el(
      "div",
      {
        display: "flex",
        width: "100%",
        height: "100%",
        backgroundColor: BADGE_COLOR.base,
        border: `${px(1)}px solid ${BADGE_COLOR.line}`,
      },
      [
        el(
          "div",
          {
            display: "flex",
            width: px(32),
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: BADGE_COLOR.raised,
            borderRight: `${px(1)}px solid ${BADGE_COLOR.line}`,
          },
          [
            {
              type: "img",
              props: { src: mark, width: markHeight * LOGO_ASPECT, height: markHeight },
            },
          ],
        ),

        el(
          "div",
          {
            display: "flex",
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
          },
          [
            el(
              "div",
              {
                display: "flex",
                fontFamily: "Geist Mono",
                fontWeight: 700,
                fontSize: px(11),
                lineHeight: 1,
                letterSpacing: `${px(-0.2)}px`,
                borderBottom: `${px(1)}px solid ${BADGE_COLOR.brand}`,
                paddingBottom: px(2),
              },
              [
                el("span", { color: BADGE_COLOR.ink }, "rcn"),
                el("span", { color: BADGE_COLOR.inkDim }, ".sh"),
              ],
            ),
          ],
        ),
      ],
    ),
    {
      width: BADGE_WIDTH * scale,
      height: BADGE_HEIGHT * scale,
      fonts: await loadFonts(),
    },
  );

  return sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
}
