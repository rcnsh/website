import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { geoEqualEarth, geoPath } from "d3-geo";
import isoCountries from "i18n-iso-countries";
import { feature } from "topojson-client";
import type { Topology } from "topojson-specification";
import atlas from "world-atlas/countries-110m.json" with { type: "json" };
import detailed from "world-atlas/countries-50m.json" with { type: "json" };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "src/lib/world.ts");

const WIDTH = 820;
const HEIGHT = 400;

const SKIP_NUMERIC = new Set(["010"]);

async function main() {
  const topology = atlas as unknown as Topology;
  const collection = feature(
    topology,
    topology.objects.countries!,
  ) as unknown as GeoJSON.FeatureCollection;

  const projection = geoEqualEarth().fitSize([WIDTH, HEIGHT], collection);

  const toPath = geoPath(projection).digits(1);

  const shapes: string[] = [];
  const drawn = new Set<string>();
  const round = (n: number) => Math.round(n * 10) / 10;

  const markerFor = (country: GeoJSON.Feature): [number, number] => {
    const { geometry } = country;
    const [[left], [right]] = toPath.bounds(country);
    if (geometry.type !== "MultiPolygon" || right - left < WIDTH / 2) return toPath.centroid(country);

    const [largest] = geometry.coordinates
      .map((coordinates) => ({ type: "Polygon" as const, coordinates }))
      .sort((a, b) => toPath.area(b) - toPath.area(a));
    return toPath.centroid(largest!);
  };

  for (const country of collection.features) {
    const numeric = String(country.id ?? "").padStart(3, "0");

    if (SKIP_NUMERIC.has(numeric)) continue;

    const d = toPath(country);
    if (!d) continue;

    const code = isoCountries.numericToAlpha2(numeric);
    if (code) drawn.add(code);

    const { name } = country.properties ?? {};

    const [cx, cy] = markerFor(country);
    const area = toPath.area(country);

    shapes.push(
      `  { code: ${code ? JSON.stringify(code) : "null"}, name: ${JSON.stringify(
        name ?? "",
      )}, area: ${round(area)}, cx: ${round(cx ?? 0)}, cy: ${round(cy ?? 0)}, d: ${JSON.stringify(d)} },`,
    );
  }

  const fine = feature(
    detailed as unknown as Topology,
    (detailed as unknown as Topology).objects.countries!,
  ) as unknown as GeoJSON.FeatureCollection;

  for (const country of fine.features) {
    const numeric = String(country.id ?? "").padStart(3, "0");
    if (SKIP_NUMERIC.has(numeric)) continue;

    const code = isoCountries.numericToAlpha2(numeric);
    if (!code || drawn.has(code)) continue;

    const [cx, cy] = markerFor(country);
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue;

    const { name } = country.properties ?? {};

    drawn.add(code);
    shapes.push(
      `  { code: ${JSON.stringify(code)}, name: ${JSON.stringify(
        name ?? code,
      )}, area: 0, cx: ${round(cx)}, cy: ${round(cy)}, d: "" },`,
    );
  }

  const missing = Object.keys(isoCountries.getAlpha2Codes()).filter(
    (code) => !drawn.has(code) && code !== "AQ",
  );
  if (missing.length > 0) {
    console.warn(
      `[world] ${missing.length} codes with no geometry: ${missing.sort().join(" ")}`,
    );
  }

  const source = `export type WorldShape = {
  code: string | null;
  name: string;
  area: number;
  cx: number;
  cy: number;
  d: string;
};

export const TINY_AREA = 45;

export const WORLD_VIEWBOX = "0 0 ${WIDTH} ${HEIGHT}" as const;

export const WORLD_SHAPES: readonly WorldShape[] = [
${shapes.join("\n")}
];
`;

  await writeFile(OUT, source);

  const kb = Math.round(Buffer.byteLength(source) / 1024);
  console.log(
    `[world] ${shapes.length} outlines, ${drawn.size} with an ISO code — ${kb} KB to src/lib/world.ts`,
  );
}

await main();
