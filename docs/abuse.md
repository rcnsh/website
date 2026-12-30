# Denial of wallet

The Workers Paid plan bills per request and per CPU millisecond. There is no
spend cap behind it. So the interesting failure mode
for this site is not someone taking it down — it is someone leaving it up and
running the meter.

This is what the account is exposed to, what the repository does about it, and
what has to be done in the dashboard because code cannot express it.

## What actually costs money

Rates below are Workers Paid, September 2026.

| Surface | Billed as | Bounded by |
| --- | --- | --- |
| Prerendered pages, CSS, fonts, `/og/*` | Nothing. Static asset requests are free and unlimited | — |
| SSR routes and `/api/*` | $0.30/M requests over 10M, $0.02/M CPU-ms over 30M | `limits.cpu_ms` + `ratelimits`, both in `wrangler.jsonc` |
| `/api/files/*` and the FilesRoot island | The above, but more CPU each — they read the whole bucket tree out of KV | `SCAN_BUDGET`, 80/min |
| `/api/files/meta` | Up to 48 ranged R2 reads (24 MiB) and a demux on a cold key; measured at 26 ms CPU cold for a one-hour 60 fps MOV with its moov at the end | `API_BUDGET`, and a KV entry per object and upload time, so each file is parsed once. The KV key space is bounded by the bucket's contents: a key that does not exist 404s before anything is written. A file over the read budget is cached as unsupported; any other failure is not cached and costs its reads again |
| `/api/files/thumbs` | Owner-only R2 writes under `.thumbs/` | Owner session plus same-origin check before the body is read, `Content-Length` capped before parsing. Anyone else gets `{ owner: false }` without a D1 read unless they hold a session cookie |
| D1 | $1.00/M rows written, $0.001/M rows read | Sessions are the only unauthenticated write path; `AUTH_BUDGET` caps it at 10/min. Reads are bounded by the caches below rather than by the budget: `/api/guestbook/list` was 26 rows on every call and is now answered from the edge |
| KV | $5.00/M writes, $0.50/M reads over the included 1M/10M | Writes happen on cache fill and invalidation only. Nothing user-facing writes to KV directly — which is why an endpoint that *invalidates* is worth more attention than one that reads |
| R2 | $0.36/M class B ops. Egress is free | `upload.rcn.sh` is the `rcn-upload` Worker (`workers/upload`), so each file request is also a billed Worker request, plus a D1 read when its 10s copy of the folder rules is stale: `FILE_BUDGET`, 300/min, and its own `limits.cpu_ms` of 100. `/api/files/download` streams private files only, to the owner: `DOWNLOAD_BUDGET`, 300/min; a public key is a 404 while `PUBLIC_BUCKET_URL` is set |

Worst case with everything in this repository working and no dashboard rules at
all: the Worker is not bounded — per-client budgets are per Cloudflare location, so a caller spread
across colos multiplies its allowance by however many it reaches, and a refused
request is still billed. The WAF rule below closes that gap for the routes it
names.

## What the repository does

- **`limits.cpu_ms`** in `wrangler.jsonc`. The default is 30 seconds of CPU
  per invocation. 500ms is two orders of magnitude above what the site needs, and cuts the worst case
  per request by 60x. This is the single highest-leverage line here: CPU past
  the included allowance costs 30x more per request than the request does.
- **`ratelimits` bindings**, spent in `src/lib/throttle.ts` from the middleware,
  before `next()` and so before any route touches D1, KV or R2, and in
  `workers/upload/src/handler.ts` before it reads the rules or the bucket. Counted in the
  same isolate the Worker already runs in: no subrequest, no latency, no charge.
- **Caching.** See below.

`overBudget` (`shared/rate-limit.ts`) fails open — a missing binding, a
missing client address, a limiter that throws. A cost control that takes the
site down when it misfires is a worse outage than the bill it prevents.

### Caching

A budget bounds what one caller can spend. A cache cuts what each request
costs, for everyone: a hit saves the D1 and KV reads and most of the CPU. It
does not save the request charge, because the Worker itself reads the Cache API.

| Surface | Held by | For |
| --- | --- | --- |
| Prerendered documents | `_headers`, `s-maxage` | 600s at the edge |
| Server islands, as a class | `Cache-Control` from `src/middleware.ts` | 60s in the browser |
| `/api/guestbook/list` | Cache API, keyed on the re-encoded cursor | 60s |
| `/api/files/search` | Cache API, keyed on the normalised query | 60s |
| `/api/spotify/now-playing` | Cache API, one key | 10s |

Every one of those keys is bounded on purpose. Search has a length cap; the
guestbook cursor is re-encoded from a validated pair, so junk collapses onto the
first page rather than minting an entry per garbage string. **An unbounded cache
key turns a cache into an amplifier** — the caller chooses how many entries you
store, and misses every time.

Every now-playing poll invokes the Worker, cached or not, which is why the
client polls at 30s rather than 20s.

One exception, deliberate: `/guestbook`'s totals, countries and first page (the
`GuestbookTotals`, `GuestbookCountries` and `GuestbookEntries` islands) are not
cached, so the page a post redirects to shows it. Each answers from KV, which
the write drops. The page itself is static; who is reading comes from
`/api/guestbook/signer`, which is private.

## What the dashboard has to do

Two things code cannot do.

### 1. A rate limiting rule, so a flood never reaches the Worker

The Worker budgets are counted after the Worker starts, which means the request
is already billed. Cloudflare's security phases run before Workers do — DDoS
protection, then custom rules, then rate limiting rules — and a request blocked
in one of them never invokes the Worker at all.

The zone's rules don't apply to requests sent directly to `workers.dev`.
Both Workers disable that address with `workers_dev: false` in `wrangler.jsonc`.
Keep this setting in the site's configuration. It lists no routes, so Wrangler
would otherwise re-enable the address on every deploy.

The zone is on the **Free plan**: one rate limiting rule, matching on Path only,
counting by IP, with a 10-second window and a 10-second block. It is spent on
the costly routes: `/api/files/search`, `/api/guestbook/list` and
`/api/multiplayer*`, at 30 requests per 10 seconds. Read it with:

```
cf rulesets entrypoint get http_ratelimit --zone rcn.sh
```

**Do not widen it to `/api/`.** A path-only rule applies to every hostname on
the zone, so it would limit every other app under `rcn.sh`, and a shared address
(a campus, an office) would be blocked from all of them at once. It would also
catch `/api/files/meta` and `/api/files/download`, which a folder of media calls
once or more per file.

It cannot cover `upload.rcn.sh` either, since its paths are file names. **Pro**
can match Host and has two rules, enough to give that hostname its own.

### 2. Notifications, because nothing here is a spend cap

None of the above stops a bill; it only slows one down. The only thing that
tells you it is happening is a notification. The account has two budget alerts
that email at steps from $10 to $150 of usage in a billing period. Read them
with `cf alerting policies list`.

## If it is happening now

In rough order of how much it costs to be wrong:

1. **Look before acting.** Workers & Pages → the Worker → Metrics, and Security
   → Events. Both Workers have `observability` on, so Workers Logs has the
   429s; the upload Worker logs one request in ten. A spike shaped like one path from a handful of ASNs is an attack; a
   spike across every path is a link somewhere.
2. **Tighten the rate limiting rule.** Lower the threshold, or point it at the
   one path being hit. Reversible in a click, and it is the change that
   actually stops the meter.
3. **Add a custom rule** if the traffic has a signature — an ASN, a country, a
   user agent. It can match Host, so it is the one that covers `upload.rcn.sh`. Custom rules run before rate limiting and take a Block action.
   Do not block a whole country to stop one host.
4. **Last resort**: `wrangler delete`, or disable the route, and serve nothing.
   Costs nothing and does nothing. Prefer any step above it.

## When adding a route

A new route under `src/pages/api/` inherits `API_BUDGET` automatically — the
middleware catches everything the Worker renders. It needs its own budget in
`bucketFor()` only if it is unusually expensive per call, the way the bucket
tree reads are, or unusually dangerous per call, the way the OAuth callback's
D1 writes are.

Three questions worth asking, in order of how much they have cost here:

1. **Does it invalidate a cache?** Then it is an amplifier, and the budget on
   it is the wrong control. **Invalidate only when something changed**, or a
   caller can keep dropping the KV keys that guard a full table scan.
2. **Is its cache key attacker-controlled?** Bound it, or the cache becomes the
   thing being filled.
3. **Does it read the session?** Then it must not be a server island. Islands
   are marked public as a class in `src/middleware.ts`, so a personalised one
   would have one reader's fragment served to another. Nothing enforces this —
   see `CLAUDE.md`.

Namespace ids are account-wide, not per-Worker. The site and the
upload Worker use the 2000 range; nusmodfinder and music-warehouse use the 1000
range. Two bindings sharing an id share their counters, so a future Worker
should take another range.
