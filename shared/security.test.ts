import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BUCKET_ORIGIN,
  completePolicy,
  headersFile,
  securityHeaders,
  SCRIPT_SOURCES,
} from "./security.ts";

describe("security headers", () => {
  test("the generated file carries every header the Worker sets", () => {
    const file = headersFile();

    for (const [name, value] of Object.entries(securityHeaders())) {
      assert.ok(
        file.includes(`  ${name}: ${value}`),
        `public/_headers is missing ${name}`,
      );
    }
  });

  test("the file is shaped the way Cloudflare parses it", () => {
    const lines = headersFile().split("\n");
    const rule = lines.indexOf("/*");

    assert.ok(rule !== -1, "no path pattern");
    for (const line of lines.slice(rule + 1)) {
      if (line === "") continue;
      assert.match(line, /^ {2}[\w-]+: .+$/, `not a header line: ${line}`);
    }
  });

  test("no localhost exception reaches the policy", () => {
    assert.ok(!securityHeaders()["Content-Security-Policy"].includes("localhost"));
  });

  test("the Web Analytics beacon is admitted by host", () => {
    assert.ok(
      SCRIPT_SOURCES.includes("https://static.cloudflareinsights.com"),
      "the beacon host must be in SCRIPT_SOURCES, or Astro's <meta> blocks it",
    );
  });

  test("same-origin scripts survive the meta policy", () => {
    assert.ok(SCRIPT_SOURCES.includes("'self'"));
  });

  test("WebAssembly may compile, and eval may not", () => {
    assert.ok(SCRIPT_SOURCES.includes("'wasm-unsafe-eval'"));
    assert.ok(!SCRIPT_SOURCES.includes("'unsafe-eval'"));
  });

  test("every script source reaches the header", () => {
    const policy = securityHeaders()["Content-Security-Policy"];

    for (const source of SCRIPT_SOURCES) {
      assert.ok(policy.includes(source), `script-src is missing ${source}`);
    }
  });

  test("file previews can play and range-read the bucket", () => {
    const policy = securityHeaders()["Content-Security-Policy"];
    const directive = (name: string) =>
      policy.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

    assert.equal(BUCKET_ORIGIN, "https://upload.rcn.sh");
    for (const name of ["connect-src", "media-src", "img-src"]) {
      assert.ok(directive(name).split(" ").includes(BUCKET_ORIGIN), `${name} is missing the bucket`);
    }
    assert.ok(directive("media-src").split(" ").includes("'self'"));
  });

  test("securityHeaders() takes no required argument, a route included", () => {
    assert.equal(securityHeaders.length, 0);
  });
});

describe("completePolicy", () => {
  const astro =
    "script-src 'self' 'sha256-abc'; style-src 'self' 'sha256-def'; style-src-attr 'unsafe-inline';";

  test("adds the base directives a route's policy lacks", () => {
    const policy = completePolicy(astro);
    for (const directive of [
      "default-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      `connect-src 'self' ${BUCKET_ORIGIN}`,
    ]) {
      assert.ok(policy.includes(directive), `missing ${directive}`);
    }
  });

  test("never loosens the route's own script-src", () => {
    const policy = completePolicy(astro);
    assert.equal(policy.match(/(^|; )script-src /g)?.length, 1);
    assert.ok(!/script-src[^;]*'unsafe-inline'/.test(policy));
  });

  test("leaves a complete policy alone", () => {
    const full = securityHeaders()["Content-Security-Policy"];
    assert.equal(completePolicy(full), full);
  });
});

const readJson = (relative: string) => JSON.parse(readFileSync(new URL(relative, import.meta.url), "utf8"));

describe("bucket origin", () => {
  test("the site's PUBLIC_BUCKET_URL is BUCKET_ORIGIN", () => {
    const config = readJson("../wrangler.jsonc");
    assert.equal(new URL(config.vars.PUBLIC_BUCKET_URL).origin, BUCKET_ORIGIN);
  });

  test("the upload Worker is routed on BUCKET_ORIGIN's host", () => {
    const config = readJson("../workers/upload/wrangler.jsonc");
    const patterns = config.routes.map((route: { pattern: string }) => route.pattern);
    assert.deepEqual(patterns, [new URL(BUCKET_ORIGIN).host]);
  });
});
