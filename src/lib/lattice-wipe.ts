import { fullScreenProgram, rgb } from "./lattice/program.ts";

const SIDE = 16;
export const COVER_CLOSE_MS = 260;
const COVER_OPEN_MS = 460;

const FRAGMENT = `
precision highp float;
uniform float uHeight;
uniform float uSide;
uniform float uCovered;
uniform vec3 uGround;

float chance(vec2 cell) {
  return fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec2 at = vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y);
  float rise = uSide * 0.8660254;
  float row = floor(at.y / rise);
  float down = fract(at.y / rise);
  float across = at.x / (uSide * 0.5);
  // The slanted edges in a row sit on every other whole number; which ones
  // depends on the row. Two of them bound each triangle.
  float odd = 1.0 - mod(row, 2.0);
  float col = floor((across + down - odd) * 0.5) + floor((across - down - odd) * 0.5) + odd;
  if (chance(vec2(row, col)) >= uCovered) discard;
  gl_FragColor = vec4(uGround, 1.0);
}`;

interface LatticeCover {
  ready: () => boolean;
  close: () => void;
  open: () => void;
  clear: () => void;
}

export function latticeCover(): LatticeCover | null {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl", { antialias: false, premultipliedAlpha: true });
  if (!gl) return null;

  const build = () => {
    const program = fullScreenProgram(gl, FRAGMENT);
    if (!program) return null;
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    return { height: uniform("uHeight"), side: uniform("uSide"), covered: uniform("uCovered"), ground: uniform("uGround") };
  };
  const built = build();
  if (!built) return null;
  let at = built;

  canvas.setAttribute("aria-hidden", "true");
  Object.assign(canvas.style, {
    position: "fixed",
    left: "0",
    top: "var(--header-h)",
    width: "100%",
    height: "calc(100% - var(--header-h))",
    zIndex: "40",
    pointerEvents: "none",
    display: "none",
  });
  document.documentElement.appendChild(canvas);

  let frame = 0;
  let covered = 0;

  const show = () => {
    canvas.style.display = "block";
    const scale = Math.min(devicePixelRatio, 2);
    const box = canvas.getBoundingClientRect();
    canvas.width = Math.round(box.width * scale);
    canvas.height = Math.round(box.height * scale);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(at.height, canvas.height);
    gl.uniform1f(at.side, SIDE * scale);
    gl.uniform3fv(at.ground, rgb(getComputedStyle(document.documentElement).getPropertyValue("--color-base")));
  };

  const draw = (share: number) => {
    covered = share;
    gl.uniform1f(at.covered, share);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const clear = () => {
    cancelAnimationFrame(frame);
    covered = 0;
    canvas.style.display = "none";
  };

  const run = (ms: number, closing: boolean) => {
    cancelAnimationFrame(frame);
    const from = covered;
    if (!closing && from === 0) return clear();
    show();
    const began = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - began) / ms));
      draw(closing ? from + (1 - from) * t * t : from * (1 - t) ** 3);
      if (t < 1) frame = requestAnimationFrame(step);
      else if (!closing) clear();
    };
    frame = requestAnimationFrame(step);
  };

  canvas.addEventListener("webglcontextlost", (event) => event.preventDefault());
  canvas.addEventListener("webglcontextrestored", () => {
    clear();
    at = build() ?? at;
  });

  return {
    ready: () => !gl.isContextLost(),
    close: () => run(COVER_CLOSE_MS, true),
    open: () => run(COVER_OPEN_MS, false),
    clear,
  };
}
