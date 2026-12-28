import { LOGO_POLYGONS, LOGO_VIEWBOX } from "../logo.ts";
import { COVER_EVENT, currentCover } from "../lattice-source.ts";
import { cssPixels } from "../css-length.ts";
import { liveUpdates, motionReduced, onPrefChange } from "../prefs.ts";
import { coverTone, drawCover } from "./cover.ts";
import { canvasTop, type CoverLayout, coverTexels, footDepth, OVERSCAN, placeCover, placeMark, type Rect } from "./geometry.ts";
import { fullScreenProgram, rgb } from "./program.ts";
import { FRAGMENT, QUIET_MAX } from "./shader.ts";
import { BLANK, standIn } from "./stand-in.ts";
import type { ToneCurve } from "./tone.ts";

type Source = { kind: 0 | 1; rect: Rect; key: string };

const CELL_WIDE = 16;
const CELL_NARROW = 17;
const CELL_SMALL = 13;
const SMALL_FIELD = 900;
const NARROW_BELOW = 768;
const MAX_PIXEL_RATIO = 1.5;
const MAX_PIXELS = 2 ** 24;

const POINTER_REACH = { wide: 156, narrow: 110, small: 84 } as const;

const cellOverride = (): number | null => {
  if (!import.meta.env?.DEV) return null;
  const px = Number(new URLSearchParams(location.search).get("cell"));
  return px >= 6 && px <= 64 ? px : null;
};

const DRAWING_OVERDUE_MS = 4000;
const MARK_INTRO_MS = 2500;

const POINTER_LINGER_MS = 900;

const REVEAL_SECONDS = 1.5;
const MIX_SECONDS = 1.25;

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t: number) => 1 - (1 - t) ** 4;

const blend = (a: number[], b: number[], t: number) =>
  a.map((channel, index) => channel + (b[index] - channel) * t) as [number, number, number];

function drawMark(): HTMLCanvasElement {
  const [minX, minY, width, height] = LOGO_VIEWBOX.split(" ").map(Number) as [number, number, number, number];
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = Math.round((1024 * height) / width);
  const context = canvas.getContext("2d")!;
  const scale = canvas.width / width;
  const tones = ["#ffffff", "#b4b4b4"];
  context.scale(scale, scale);
  context.translate(-minX, -minY);
  LOGO_POLYGONS.forEach((polygon, index) => {
    context.fillStyle = tones[index];
    context.fill(new Path2D(`M${polygon.points}Z`));
  });
  return canvas;
}

const textFont = () =>
  `700 440px ${getComputedStyle(document.documentElement).getPropertyValue("--font-mono") || "monospace"}`;

function drawText(text: string, font: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 420;
  const context = canvas.getContext("2d")!;
  context.font = font;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#ffffff";
  context.fillText(text, canvas.width / 2, canvas.height / 2 + 24, canvas.width);
  return canvas;
}

function svgPicture(svg: SVGSVGElement): string {
  const viewBox = svg.getAttribute("viewBox")!;
  const [, , width, height] = viewBox.split(" ").map(Number);
  const shapes = [...svg.querySelectorAll<SVGElement>("path, circle, rect, polygon")]
    .map((shape) => ({ shape, level: Number(shape.dataset.level ?? 4) }))
    .sort((a, b) => a.level - b.level)
    .map(({ shape, level }) => {
      const grey = Math.round(((level + 0.5) / 5) * 255);
      const copy = shape.cloneNode(false) as SVGElement;
      for (const name of ["class", "style", "data-level"]) copy.removeAttribute(name);
      copy.setAttribute("fill", `rgb(${grey},${grey},${grey})`);
      if (level >= 3) {
        copy.setAttribute("stroke", `rgb(${grey},${grey},${grey})`);
        copy.setAttribute("stroke-width", String(width * 0.022));
        copy.setAttribute("stroke-linejoin", "round");
      }
      return copy.outerHTML;
    })
    .join("");
  const markup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${width}" height="${height}">${shapes}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`lattice: could not load ${url}`));
    image.src = url;
  });
}

export function startLattice(canvas: HTMLCanvasElement): void {
  const page = canvas.parentElement!;
  const gl = canvas.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: true });
  if (!gl) return;

  const textureOf = (picture: TexImageSource) => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  };

  const textures = new Map<string, WebGLTexture>();
  const covers = new Map<string, { image: HTMLImageElement; tone: ToneCurve }>();
  const coverSizes = new Map<string, number>();
  const aspects = new Map<string, number>();

  const build = () => {
    const program = fullScreenProgram(gl, FRAGMENT);
    if (!program) return null;
    gl.enable(gl.SCISSOR_TEST);

    const uniform = (name: string) => gl.getUniformLocation(program, name);

    const style = getComputedStyle(document.documentElement);
    const raised = rgb(style.getPropertyValue("--color-raised"));
    const deep = rgb(style.getPropertyValue("--color-brand-deep"));
    const brand = rgb(style.getPropertyValue("--color-brand"));
    [raised, blend(raised, deep, 0.4), blend(raised, deep, 0.65), deep, brand].forEach((colour, level) => {
      gl.uniform3fv(uniform(`uLevel${level}`), colour);
    });

    textures.clear();
    coverSizes.clear();
    textures.set("mark", textureOf(drawMark()));
    textures.set(BLANK, textureOf(new ImageData(1, 1)));

    return {
      resolution: uniform("uResolution"),
      field: uniform("uField"),
      cell: uniform("uCell"),
      gap: uniform("uGap"),
      time: uniform("uTime"),
      reveal: uniform("uReveal"),
      mix: uniform("uMix"),
      fade: uniform("uFade"),
      narrow: uniform("uNarrow"),
      band: uniform("uBand"),
      whole: uniform("uWhole"),
      pointer: uniform("uPointer"),
      reach: uniform("uReach"),
      quiet: uniform("uQuiet"),
      quietCount: uniform("uQuietCount"),
      from: uniform("uFrom"),
      to: uniform("uTo"),
      fromRect: uniform("uFromRect"),
      toRect: uniform("uToRect"),
      fromKind: uniform("uFromKind"),
      toKind: uniform("uToKind"),
    };
  };

  const built = build();
  if (!built) return;
  let locations = built;

  let host: HTMLElement | null = null;
  let want = "mark";
  let from: Source = { kind: 1, rect: { x: 0, y: 0, w: 1, h: 1 }, key: "mark" };
  let to: Source = from;
  let mixStarted = Number.NEGATIVE_INFINITY;
  let revealStarted = performance.now();
  let arrived = false;
  let frame = 0;
  let visible = false;
  let ratio = 1;
  let pageFrame = Number.POSITIVE_INFINITY;
  let narrow = false;
  let fieldSize = { w: 0, h: 0 };
  let foot = 0;
  let top = 0;
  const pointer = { x: 0, y: 0, strength: 0, target: 0, tx: 0, ty: 0, moved: Number.NEGATIVE_INFINITY };

  const still = () => motionReduced() || !liveUpdates();
  const smallField = () => fieldSize.h < 520 * ratio;
  const boxed = () => narrow || fieldSize.w < SMALL_FIELD * ratio;
  const wideCell = cellOverride() ?? CELL_WIDE;
  const pointerReach = () => (smallField() ? POINTER_REACH.small : narrow ? POINTER_REACH.narrow : POINTER_REACH.wide) * ratio;
  const cellSize = () => (smallField() ? CELL_SMALL : narrow ? CELL_NARROW : wideCell) * ratio;
  const titleBand = () => Boolean(host?.classList.contains("page-band"));
  const coverLayout = (): CoverLayout => {
    if (!smallField()) return narrow ? "narrow" : "wide";
    if (!titleBand()) return "compact";
    return narrow ? "square" : "band";
  };

  const place = (key: string): Rect => {
    if (key === BLANK) return { x: -1e6, y: -1e6, w: 1, h: 1 };
    const cell = cellSize();
    const frame = pageFrame * ratio;
    const inset = Math.max((fieldSize.w - frame) / 2, 0) + 22 * ratio;
    if (key.startsWith("cover:")) return placeCover(fieldSize, coverLayout(), inset, foot);
    if (key.startsWith("text:")) {
      const w = Math.min(fieldSize.w - 56 * ratio, 560 * ratio);
      return { x: 28 * ratio, y: 50 * ratio, w, h: (w * 420) / 1024 };
    }
    if (key.startsWith("svg:")) {
      const aspect = aspects.get(key) ?? 2;
      const w = narrow
        ? Math.min(fieldSize.w - inset * 2, fieldSize.h * 0.9 * aspect)
        : Math.min((fieldSize.w - inset * 2) * 0.5, fieldSize.h * 0.84 * aspect);
      const h = w / aspect;
      return { x: narrow ? (fieldSize.w - w) / 2 : fieldSize.w - inset - w, y: (fieldSize.h - h) / 2, w, h };
    }
    if (narrow && fieldSize.h > 520 * ratio)
      return placeMark(fieldSize, cell, { share: 1, alignX: 0.5, alignY: 0, inset: 22 * ratio });
    if (smallField() && boxed())
      return placeMark(fieldSize, cell, {
        share: narrow ? 0.5 : 0.62,
        alignX: 1,
        alignY: 0,
        inset: (narrow ? 16 : 24) * ratio,
        maxScale: 2,
      });
    return placeMark(fieldSize, cell, { share: smallField() ? 0.36 : 0.44, alignX: 1, alignY: 0.46, inset });
  };

  const resize = () => {
    const root = getComputedStyle(document.documentElement);
    pageFrame = cssPixels(root.getPropertyValue("--container-page"), Number.parseFloat(root.fontSize)) ?? Number.POSITIVE_INFINITY;
    narrow = window.innerWidth < NARROW_BELOW;
    const wide = canvas.clientWidth;
    const tall = Math.round(window.innerHeight * (1 + OVERSCAN * 2));
    ratio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO, Math.sqrt(MAX_PIXELS / Math.max(wide * tall, 1)));
    const width = Math.round(wide * ratio);
    const height = Math.round(tall * ratio);
    canvas.style.height = `${tall}px`;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
  };

  const coverTexture = (key: string, rect: Rect) => {
    const art = covers.get(key);
    if (!art || !fieldSize.w) return;
    const size = coverTexels(rect, cellSize());
    if (textures.has(key) && coverSizes.get(key) === size) return;
    gl.deleteTexture(textures.get(key) ?? null);
    textures.set(key, textureOf(drawCover(art.image, size, art.tone)));
    coverSizes.set(key, size);
  };

  const replace = (source: Source): Source => {
    const rect = place(source.key);
    coverTexture(source.key, rect);
    return { ...source, rect };
  };

  const prune = () => {
    const cover = currentCover();
    const playing = cover ? `cover:${cover}` : "";
    for (const key of covers.keys()) {
      if (key === from.key || key === to.key || key === want || key === playing) continue;
      const texture = textures.get(key);
      if (texture) gl.deleteTexture(texture);
      textures.delete(key);
      coverSizes.delete(key);
      covers.delete(key);
    }
  };

  const show = (key: string) => {
    const fresh = arrived;
    if (key !== BLANK) arrived = false;
    if (to.key === key) return;
    const awaited = to.key === BLANK;
    from = to;
    to = replace({ kind: key.startsWith("cover:") ? 0 : 1, rect: place(key), key });
    if (fresh && !awaited) {
      from = to;
      mixStarted = Number.NEGATIVE_INFINITY;
      revealStarted = performance.now();
    } else mixStarted = still() ? Number.NEGATIVE_INFINITY : performance.now();
    prune();
    wake();
  };

  const resolve = () => {
    const asked = host?.dataset.lattice || "mark";
    const holding = asked === "cover" && performance.now() < introUntil;
    const cover = asked === "cover" && !holding ? currentCover() : null;
    const drawing = asked.startsWith("svg:") ? document.querySelector<SVGSVGElement>(asked.slice(4)) : null;
    const picture = drawing && svgPicture(drawing);
    const key = cover
      ? `cover:${cover}`
      : asked.startsWith("text:")
        ? asked
        : picture
          ? `${asked}:${picture}`
          : asked.startsWith("svg:")
            ? BLANK
            : "mark";
    want = key;

    pending?.disconnect();
    clearTimeout(overdue);
    if (asked.startsWith("svg:") && !drawing) {
      overdue = window.setTimeout(() => show("mark"), DRAWING_OVERDUE_MS);
      pending = new MutationObserver(() => {
        if (document.querySelector(asked.slice(4))) resolve();
      });
      pending.observe(document.body, { childList: true, subtree: true });
    }

    if (holding) {
      const next = currentCover();
      const nextKey = next ? `cover:${next}` : "";
      if (next && !covers.has(nextKey))
        loadImage(next)
          .then((image) => covers.set(nextKey, { image, tone: coverTone(image) }))
          .catch(() => {});
    }

    if (textures.has(key) || covers.has(key)) return show(key);

    if (key.startsWith("text:")) {
      const text = key.slice(5);
      const font = textFont();
      const write = () => {
        textures.set(key, textureOf(drawText(text, font)));
        show(key);
      };
      if (document.fonts.check(font, text)) return write();
      show(standIn(asked, to.key));
      document.fonts
        .load(font, text)
        .catch(() => {})
        .then(() => {
          if (want === key) write();
        });
      return;
    }

    show(standIn(asked, to.key));
    loadImage(cover ?? picture!)
      .then((image) => {
        if (cover) covers.set(key, { image, tone: coverTone(image) });
        else aspects.set(key, image.naturalWidth / Math.max(image.naturalHeight, 1));
        if (!cover) textures.set(key, textureOf(image));
        if (want === key) show(key);
        else prune();
      })
      .catch(() => {
        if (cover && want === key) show("mark");
      });
  };

  const quietBoxes = new Float32Array(QUIET_MAX * 4);
  const measureQuiet = (origin: { x: number; y: number }) => {
    const bottom = origin.y + canvas.height / ratio;
    let i = 0;
    for (const element of document.querySelectorAll("[data-lattice-quiet]")) {
      if (i === QUIET_MAX) break;
      const r = element.getBoundingClientRect();
      if (r.width === 0 || r.bottom < origin.y || r.top > bottom || r.right < 0 || r.left > innerWidth) continue;
      const x = r.left - origin.x;
      const y = r.top - origin.y;
      quietBoxes.set([x * ratio, y * ratio, (x + r.width) * ratio, (y + r.height) * ratio], i++ * 4);
    }
    return i;
  };

  const draw = (now: number) => {
    frame = 0;
    if (!host || document.hidden || gl.isContextLost()) return;
    if (!host.isConnected) {
      bind();
      if (!host) return;
    }

    pointer.target = now - pointer.moved < POINTER_LINGER_MS ? 1 : 0;
    const uncovering = !still() && (pointer.target > 0 || pointer.strength > 0.01);
    gl.scissor(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!visible && !uncovering) {
      pointer.strength = 0;
      return;
    }

    const box = host.getBoundingClientRect();
    const sheet = page.getBoundingClientRect();
    const moved = canvasTop(top, -sheet.top, window.innerHeight);
    if (moved !== top) {
      top = moved;
      canvas.style.transform = `translateY(${top}px)`;
    }
    const origin = { x: sheet.left, y: sheet.top + top };
    const field = { x: (box.left - origin.x) * ratio, y: (box.top - origin.y) * ratio, w: box.width * ratio, h: box.height * ratio };
    const footNow = footDepth(box, host.querySelector("[data-lattice-foot]")?.getBoundingClientRect() ?? null, ratio);
    if (field.w !== fieldSize.w || field.h !== fieldSize.h || footNow !== foot) {
      fieldSize = { w: field.w, h: field.h };
      foot = footNow;
      from = replace(from);
      to = replace(to);
    }

    const frozen = still();
    const mix = frozen ? 1 : Math.min((now - mixStarted) / 1000 / MIX_SECONDS, 1);
    const reveal = frozen ? 1 : Math.min((now - revealStarted) / 1000 / REVEAL_SECONDS, 1);
    if (mix >= 1 && from !== to) {
      from = to;
      prune();
    }

    pointer.strength += (pointer.target - pointer.strength) * 0.08;
    pointer.x += (pointer.tx - pointer.x) * 0.16;
    pointer.y += (pointer.ty - pointer.y) * 0.16;

    const screenTop = -origin.y * ratio;
    const screenBottom = screenTop + window.innerHeight * ratio;
    const fieldBottom = field.y + field.h;
    const reachable = field.y < canvas.height && fieldBottom > 0;
    const onScreen = field.y < screenBottom && fieldBottom > screenTop;
    const rows = [...(reachable ? [field.y, fieldBottom] : []), ...(uncovering ? [screenTop, screenBottom] : [])];
    const first = Math.max(0, Math.floor(Math.min(...rows)));
    const last = Math.min(canvas.height, Math.ceil(Math.max(...rows)));
    if (last > first) {
      gl.scissor(0, canvas.height - last, canvas.width, last - first);

      const cell = cellSize();
      gl.uniform2f(locations.resolution, canvas.width, canvas.height);
      gl.uniform4f(locations.field, field.x, field.y, field.w, field.h);
      gl.uniform1f(locations.cell, cell);
      gl.uniform1f(locations.gap, 1.1 * ratio);
      gl.uniform1f(locations.time, frozen ? 0 : now / 1000);
      gl.uniform1f(locations.reveal, easeOut(reveal));
      gl.uniform1f(locations.mix, easeInOut(mix));
      gl.uniform1f(locations.fade, Math.min(Math.max(-box.top / Math.max(box.height, 1), 0), 1) * 0.85);
      const layout = coverLayout();
      gl.uniform1f(locations.narrow, layout === "narrow" ? 1 : 0);
      gl.uniform1f(locations.band, layout === "band" || layout === "square" ? 1 : 0);
      gl.uniform1f(locations.whole, layout === "square" ? 1 : 0);
      gl.uniform1f(locations.reach, pointerReach());
      gl.uniform3f(locations.pointer, (pointer.x - origin.x) * ratio, (pointer.y - origin.y) * ratio, frozen ? 0 : pointer.strength);
      gl.uniform1i(locations.quietCount, measureQuiet(origin));
      gl.uniform4fv(locations.quiet, quietBoxes);
      gl.uniform4f(locations.fromRect, from.rect.x, from.rect.y, from.rect.w, from.rect.h);
      gl.uniform4f(locations.toRect, to.rect.x, to.rect.y, to.rect.w, to.rect.h);
      gl.uniform1f(locations.fromKind, from.kind);
      gl.uniform1f(locations.toKind, to.kind);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, textures.get(from.key) ?? null);
      gl.uniform1i(locations.from, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, textures.get(to.key) ?? null);
      gl.uniform1i(locations.to, 1);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    if (!frozen && (onScreen || uncovering)) frame = requestAnimationFrame(draw);
  };

  function wake() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  let pending: MutationObserver | null = null;
  let overdue = 0;
  let introUntil = 0;
  let introTimer = 0;
  let introPlayed = false;
  const startIntro = () => {
    if (still() || introPlayed) return;
    introPlayed = true;
    introUntil = performance.now() + MARK_INTRO_MS;
    introTimer = window.setTimeout(() => {
      introUntil = 0;
      resolve();
    }, MARK_INTRO_MS);
  };
  let watching: IntersectionObserver | null = null;
  let entering: IntersectionObserver | null = null;
  let arriving: MutationObserver | null = null;

  const bind = () => {
    watching?.disconnect();
    entering?.disconnect();
    host = document.querySelector<HTMLElement>("[data-lattice]");
    arriving?.disconnect();
    if (!host) {
      visible = false;
      gl.scissor(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      arriving = new MutationObserver(() => {
        if (document.querySelector("[data-lattice]")) bind();
      });
      arriving.observe(document.body, { childList: true, subtree: true });
      return;
    }
    fieldSize = { w: 0, h: 0 };
    watching = new IntersectionObserver(
      ([entry]) => {
        if (host && !host.isConnected) return bind();
        visible = Boolean(entry?.isIntersecting);
        if (visible) wake();
      },
      { rootMargin: `${OVERSCAN * 100}% 0px` },
    );
    watching.observe(host);
    entering = new IntersectionObserver(() => wake());
    entering.observe(host);
    arrived = true;
    if (!host.hasAttribute("data-lattice-intro")) {
      clearTimeout(introTimer);
      introUntil = 0;
    } else startIntro();
    resolve();
  };

  resize();
  window.addEventListener("resize", () => {
    resize();
    fieldSize = { w: 0, h: 0 };
    wake();
  });
  window.addEventListener("scroll", wake, { passive: true });
  document.addEventListener("visibilitychange", wake);
  document.addEventListener(COVER_EVENT, resolve);
  document.addEventListener("astro:after-swap", bind);
  onPrefChange("motion", wake);
  onPrefChange("live", wake);

  window.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType === "touch") return;
      pointer.tx = event.clientX;
      pointer.ty = event.clientY;
      pointer.moved = performance.now();
      wake();
    },
    { passive: true },
  );
  document.documentElement.addEventListener("pointerleave", () => {
    pointer.moved = Number.NEGATIVE_INFINITY;
  });

  canvas.addEventListener("webglcontextlost", (event) => event.preventDefault());
  canvas.addEventListener("webglcontextrestored", () => {
    const rebuilt = build();
    if (!rebuilt) return;
    locations = rebuilt;
    from = to = { kind: 1, rect: place("mark"), key: "mark" };
    resize();
    resolve();
    wake();
  });

  bind();
}
