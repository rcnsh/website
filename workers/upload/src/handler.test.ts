import { test } from "node:test";
import assert from "node:assert/strict";
import { createHandler, type Env } from "./handler.ts";

const ROWS = [
  { prefix: "", visibility: "unlisted" },
  { prefix: "ShareX/", visibility: "private" },
];

function fakeEnv({ failRules = false, overBudget = false } = {}) {
  const reads: string[] = [];
  const object = (key: string) => ({
    key,
    size: 5,
    uploaded: new Date(0),
    httpEtag: '"e"',
    body: new Blob(["hello"]).stream(),
    writeHttpMetadata: (headers: Headers) => headers.set("content-type", "text/plain"),
  });
  const read = async (key: string) => {
    reads.push(key);
    return object(key);
  };
  const env = {
    BUCKET: { head: read, get: read },
    FILE_BUDGET: { limit: async () => ({ success: !overBudget }) },
    DB: {
      prepare: () => ({
        all: async () => {
          if (failRules) throw new Error("D1 down");
          return { results: ROWS };
        },
      }),
    },
  } as unknown as Env;
  return { env, reads };
}

const get = (env: Env, path: string, method = "GET") =>
  createHandler().fetch(new Request(`https://upload.rcn.sh${path}`, { method }), env);

test("answers a path that names no key with the shared bad-request refusal", async () => {
  const { env, reads } = fakeEnv();
  const response = await get(env, "/%E0");
  assert.equal(response.status, 400);
  assert.equal(reads.length, 0);
});

test("serves a public key", async () => {
  const { env } = fakeEnv();
  const response = await get(env, "/misc/notes.txt");
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "hello");
});

test("refuses a private key, and its thumbs, as not found without touching the bucket", async () => {
  const { env, reads } = fakeEnv();
  for (const path of ["/ShareX/backup.tar.gz", "/.thumbs/ShareX/backup.tar.gz.poster.webp"]) {
    for (const method of ["GET", "HEAD"]) {
      const response = await get(env, path, method);
      assert.equal(response.status, 404, `${method} ${path}`);
      assert.equal(response.headers.get("cache-control"), "no-store");
    }
  }
  assert.deepEqual(reads, []);
});

test("a caller over budget gets a 429 the site can read, before D1 or the bucket is touched", async () => {
  const { env, reads } = fakeEnv({ overBudget: true, failRules: true });
  const headers = { "cf-connecting-ip": "1.2.3.4", origin: "https://rcn.sh" };
  const request = new Request("https://upload.rcn.sh/misc/notes.txt", { headers });
  const response = await createHandler().fetch(request, { ...env, ALLOWED_ORIGINS: "https://rcn.sh" });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "60");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("access-control-allow-origin"), "https://rcn.sh");
  assert.deepEqual(reads, []);
});

test("refuses dot paths and traversal", async () => {
  const { env, reads } = fakeEnv();
  for (const path of ["/.env", "/a/.git/HEAD", "/a/%2E%2E/ShareX/backup.tar.gz"]) {
    assert.equal((await get(env, path)).status, 404, path);
  }
  assert.deepEqual(reads, []);
});

test("refuses everything while the rules cannot be read", async () => {
  const { env, reads } = fakeEnv({ failRules: true });
  const response = await get(env, "/misc/notes.txt");
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(reads, []);
});

const ranged = (env: Env, path: string, range: string) =>
  createHandler().fetch(new Request(`https://upload.rcn.sh${path}`, { headers: { range } }), env);

test("a range R2 refuses is a 416 that names the size; any other R2 failure is not", async () => {
  const { env } = fakeEnv();
  const bucket = env.BUCKET as unknown as { get: (key: string, options?: { range?: Headers }) => Promise<unknown> };
  const original = bucket.get;
  bucket.get = async (key, options) => {
    if (options?.range) throw new Error("get: The requested range is not satisfiable (10039)");
    return original(key);
  };
  const refused = await ranged(env, "/music/a.mp3", "bytes=999-");
  assert.equal(refused.status, 416);
  assert.equal(refused.headers.get("content-range"), "bytes */5");

  bucket.get = async () => {
    throw new Error("internal error");
  };
  await assert.rejects(ranged(env, "/music/a.mp3", "bytes=0-"), /internal error/);
});

test("an empty span from R2 is a 416, and a refused range on a missing key is a 404", async () => {
  const { env } = fakeEnv();
  const bucket = env.BUCKET as unknown as {
    get: (key: string, options?: { range?: Headers }) => Promise<unknown>;
  };
  const original = await bucket.get("music/a.mp3");
  bucket.get = async () => ({ ...(original as object), range: { offset: 5 } });
  const empty = await ranged(env, "/music/a.mp3", "Bytes=5-");
  assert.equal(empty.status, 416);
  assert.equal(empty.headers.get("content-range"), "bytes */5");
  assert.equal(empty.headers.get("cache-control"), "no-store");

  bucket.get = async (_key, options) => {
    if (options?.range) throw new Error("get: The requested range is not satisfiable (10039)");
    return null;
  };
  assert.equal((await ranged(env, "/music/gone.mp3", "bytes=9-")).status, 404);
});

test("a failed precondition is a 412 that cannot be cached, whatever the object's own policy", async () => {
  const { env } = fakeEnv();
  const bucket = env.BUCKET as unknown as { get: (key: string) => Promise<unknown> };
  const original = (await bucket.get("music/a.mp3")) as Record<string, unknown>;
  bucket.get = async () => {
    const { body: _body, ...rest } = original;
    return {
      ...rest,
      writeHttpMetadata: (headers: Headers) => headers.set("cache-control", "public, max-age=31536000"),
    };
  };
  const response = await createHandler().fetch(
    new Request("https://upload.rcn.sh/music/a.mp3", { headers: { "if-match": '"other"' } }),
    env,
  );
  assert.equal(response.status, 412);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("R2 is asked only for one valid bytes range; a malformed one serves the whole file", async () => {
  const { env } = fakeEnv();
  const bucket = env.BUCKET as unknown as { get: (key: string, options?: { range?: unknown }) => Promise<unknown> };
  const asked: unknown[] = [];
  const original = bucket.get;
  bucket.get = async (key, options) => {
    asked.push(options?.range);
    return original(key);
  };
  for (const range of ["bytes=0-1,4-5", "bytes=3-1"]) {
    assert.equal((await ranged(env, "/music/a.mp3", range)).status, 200, range);
  }
  await ranged(env, "/music/a.mp3", "bytes=1-2");
  assert.deepEqual(
    asked.map((range) => (range instanceof Headers ? range.get("range") : range)),
    [undefined, undefined, "bytes=1-2"],
  );
});

test("a HEAD answers the request's conditions as a GET does, and ignores its range", async () => {
  const { env } = fakeEnv();
  const bucket = env.BUCKET as unknown as {
    get: (key: string, options: { range?: Headers; onlyIf: Headers }) => Promise<unknown>;
  };
  const original = bucket.get;
  const ranges: unknown[] = [];
  bucket.get = async (key, options) => {
    ranges.push(options.range);
    const { body, ...stored } = (await original(key, options)) as Record<string, unknown>;
    const { onlyIf } = options;
    const fails = onlyIf.get("if-none-match") === '"e"' || (onlyIf.has("if-match") && onlyIf.get("if-match") !== '"e"');
    return fails ? stored : { ...stored, body };
  };
  const cases = [
    [{ "if-none-match": '"e"' }, 304],
    [{ "if-match": '"old"' }, 412],
    [{ "if-match": '"e"', range: "bytes=1-2" }, 200],
  ] as const;
  for (const [init, status] of cases) {
    const request = new Request("https://upload.rcn.sh/misc/notes.txt", { method: "HEAD", headers: init });
    const response = await createHandler().fetch(request, env);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("etag"), '"e"');
    assert.equal(response.body, null);
    assert.equal(response.headers.get("content-length"), status === 200 ? "5" : null);
  }
  assert.deepEqual(ranges, [undefined, undefined, undefined]);
});

test("a resumed download whose If-Range names an old upload gets the whole new file", async () => {
  const { env } = fakeEnv();
  const bucket = env.BUCKET as unknown as {
    get: (key: string, options?: { range?: Headers }) => Promise<unknown>;
  };
  const original = bucket.get;
  bucket.get = async (key, options) => {
    const object = (await original(key)) as Record<string, unknown>;
    if (!options?.range) return object;
    return { ...object, range: { offset: 1, length: 2 }, body: new Blob(["el"]).stream() };
  };
  const resume = (ifRange: string) =>
    createHandler().fetch(
      new Request("https://upload.rcn.sh/music/a.mp3", { headers: { range: "bytes=1-2", "if-range": ifRange } }),
      env,
    );

  const stale = await resume('"old"');
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get("content-range"), null);
  assert.equal(await stale.text(), "hello");

  const fresh = await resume('"e"');
  assert.equal(fresh.status, 206);
  assert.equal(fresh.headers.get("content-range"), "bytes 1-2/5");
  assert.equal(await fresh.text(), "el");
});
