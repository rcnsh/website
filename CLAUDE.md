# rcn.sh

Personal site. Astro 7 (static by default, server islands for live data) on
Cloudflare Workers, with D1, R2 and KV.

```
npm run dev        # astro dev, port 4321
npm run build      # generate → wrangler types → astro check → astro build → verify:headers
npm test           # node --test over src/, shared/, workers/, scripts/
npm run lint       # comment ratchet, then biome lint (NOT format — the repo is not biome-formatted)
npm run preview    # generate, astro build, wrangler dev: local D1 and KV, the real bucket
```

`npm run deploy` does **not** run migrations. D1 schema changes need
`npm run db:migrate:remote` separately.

---

## Maintenance

Things that will break if you change them without knowing why. Most were paid
for once already; the code takes no new comments, so this is the
record.

### CSP and the router

**The one rule underneath all of this:** prerendered pages carry *two* policies
— the `_headers` one and Astro's `<meta>` — and a browser enforces both. What
runs is their **intersection**. A permission present in only one of them is not
a permission. Both known CSP bugs here were that mistake.

**Every prerendered page carries the same `<meta>` CSP.** `<ClientRouter />`
keeps one document and swaps pages into it, and a meta CSP binds the document
it was parsed with, so the entry page's policy must already allow every
page's inline scripts. Astro writes per-page hashes; the `csp-union`
integration (`astro.config.ts`, `scripts/csp-union.ts`) rewrites every page's
meta to the union of them all on `astro:build:done`, and fails the build if any
page holds an inline `<script>` or `<style>` that union does not hash. It is a
build hook rather than an npm script so Workers Builds runs it whatever command
it uses. The union stays in the meta, not `_headers`: it is already ~1,900
characters of hashes, and a `_headers` line stops at 2,000. Without it, every
soft navigation after the first blocks the new page's islands — invisible on a
direct load, which is what made it expensive to diagnose.

**The router is on prerendered pages only** (`Astro.isPrerendered` in
`Layout`). An SSR page's policy is Astro's per-response header naming only its
own scripts, and its server-island placeholders carry props encrypted per
request, so no build-time union can cover them. The router full-loads into any
page without `<ClientRouter />`, but only after fetching and discarding it, so
`SERVER_PAGES` (`src/lib/server-pages.ts`, pinned to `src/pages` by its test)
sends links into them, and into `/api/`, straight to a full load. Links out of
one are ordinary loads. Never
give a `prerender = false` page the router: soft navigation from it would run
every other page's scripts under its policy. A page that only needs to know
the reader stays prerendered and asks after load (`/guestbook`, see Caching).

**A page from another build gets a full load, never a swap.** Island host ids
are random per build, so the union's hashes are too, and island props are
encrypted with the build's key: an island URL from another build gets a 400,
and Astro leaves its fallback up for good. `reloadAcrossBuilds`
(`page-lifecycle.ts`) compares each fetched page's meta CSP with the
document's and refuses the swap when they differ, so the first click after a
deploy is a full load. For the same reason pages carry no
`stale-while-revalidate` (`staticAssets` in `shared/cache-policy.ts`): the
router fetches pages with `fetch()`, which a browser answers from a stale copy
under it, and a reload of a different page does not refresh that copy. `ASTRO_KEY`
is a Workers Builds secret (production and previews), so the key survives
deploys and a page still held at the edge keeps working islands. Rotating it
breaks every cached page's islands until the edge copies expire.

**The router submits same-origin forms itself:** it posts with `fetch`,
follows the route's redirect and swaps in the page it lands on, so the player
keeps going. `loadServerPagesDirectly` must leave form posts alone: refused,
the router retries one as a GET. A post that changes who the reader is
(signing out) carries `data-astro-reload`, since the document holds state for
the old reader. A fragment on the form's `action` survives into the page the
redirect lands on; the redirect's own fragment does not. A form's route must
answer with a redirect to a prerendered page: for a post, the router swaps in
whatever HTML comes back, router or not, under the union policy. Anything not
HTML (a 429, a 403) makes it retry the action as a GET, so those routes export
a `GET` that redirects back to the form.

**Scripts run once per document, not once per page.** Anything bound to a
page's markup goes through `onPage` (`src/lib/page-lifecycle.ts`): it runs at
once, again after every swap, and aborts its signal when the page leaves, so
window and document listeners, observers and timers must take that signal. A
page's own setup keeps firing on every later page once loaded, so it must bail
when its markup is absent. Not `astro:page-load`: the router fires the first one
on window `load`, after every image. Module state outlives the page too
(`forgetOwnerView` exists for that), and a page back from the back-forward
cache never re-runs it, so `/files` reloads there if the owner hint changed
meanwhile (signing out on `/guestbook`, then Back). Navigate from code with `navigate()` from
`astro:transitions/client`, never `location.href`, or the player stops.

**The router replaces `<html>`'s attributes on every swap** with the incoming
page's, which were rendered without the reader's. `keepReaderAttributes`
(`page-lifecycle.ts`) carries `data-motion` across; a new
attribute about the reader goes in its list. Page-level ones (`data-stats-year`,
the owner hold) are meant to drop. TopBar republishes `--header-h` per page.

**No `transition:animate`.** It emits an inline `<style>` Astro does not hash,
which the build refuses. The browser's crossfade is off in `global.css`.

**A CSP violation per policy on each navigation to a page with server islands is expected.**
Every meta CSP a page brings stays in force for the document, so the count
grows by one per page visited.
The router waits for inline module scripts by appending a `data:` script, which
`script-src` refuses; the refusal fires `error`, which is all it waits for.
Adding `data:` to `script-src` to quiet it would be a real hole. Astro's script
inlining is off (`vite.build.assetsInlineLimit`) so page scripts are files and
never depend on that wait.

**`script-src 'unsafe-inline'` must stay in `shared/security.ts`.** A browser
enforces every policy present, and prerendered pages carry both the `_headers`
policy and Astro's `<meta>`. The header is the permissive floor; the meta
hashes are what actually bind. Remove `'unsafe-inline'` and prerendered pages
become `header(no inline) ∩ meta(hashes)` — no inline script at all.

**A new script host goes in `SCRIPT_SOURCES` (`shared/security.ts`), never in
one policy alone.** Both surfaces read that list: `astro.config.ts` feeds it to
`scriptDirective.resources` for the meta, and `contentSecurityPolicy()` feeds
it to the header. Adding a host to only the header does nothing — the header is
the permissive floor and the meta is what binds, so the intersection still
refuses it. That is exactly how the Cloudflare Web Analytics beacon came to be
blocked on every prerendered page while the header named it and the test
asserting on the header stayed green.

`'self'` is in that list deliberately: Astro's `resources` *replaces* its
default rather than extending it, so dropping it would take every same-origin
script out of the meta policy.

`'wasm-unsafe-eval'` is in it too, for the palette shell's terminal, whose
WASM core will not compile without it. It is there rather than in the header
alone for the same reason as a host: the meta binds `script-src`.

**`style-src-attr 'unsafe-inline'` is required** (`astro.config.ts`). CSP
hashes do not apply to *style attributes*, so without it every runtime
`element.style.setProperty` is refused — including the nav underline placing
itself.

**Astro's meta carries `script-src` and `style-src` only.** Everything else
(`connect-src`, `media-src`, `img-src`) binds from the header alone, which is
why the bucket origin needs to be in `BUCKET_ORIGIN` (`shared/security.ts`) and
in no other policy. It must match `PUBLIC_BUCKET_URL` and the upload Worker's
route; `shared/security.test.ts` fails when they differ. Pass Astro any `directives` and that stops being true: those
hosts must then be in both policies. `worker-src` is the trap: it falls back to
`script-src`, which the meta *does* bind.

**A new `is:inline` script must be registered in `shared/inline-scripts.ts`.**
Astro never hashes an `is:inline` script; that is what `is:inline` means.
`astro.config.ts` hashes whatever that file exports. An unregistered one fails
the build on a prerendered page (`csp-union` checks) and is blocked on any
`prerender = false` route, where the policy is a real header.

### Caching

**Server islands must stay non-personalised.** `src/middleware.ts` gives
everything under `/_server-islands/*` the public `serverIslands` policy as a
class, because every island today renders public data. Add one that reads the session
and the edge will serve one reader's fragment to another. Nothing enforces
this. The exceptions are `LIVE_ISLANDS` (`islandPolicy` in `src/lib/http.ts`),
public but never cached: the guestbook's totals, countries and first page,
which the page a post or delete redirects to must show. A failed island
response is never cached either.

**`/guestbook` is prerendered; who is reading comes from
`/api/guestbook/signer`** (`private, no-store`), through `loadSigner()`
(`src/lib/guestbook-signer.ts`), one request per page shown. The form, the
signed-in line and the delete buttons render from it in the browser. Nothing
about the reader may go into the page or its islands: both are served alike
to everyone. Signing posts to `/api/guestbook/sign`, which redirects back with
`?posted` or `?error=`. Back from the back-forward cache asks again
(`useSigner`), since the page may predate a sign-out.

**Every `Cache-Control` is a named policy; never type one in a route.** The
builders (`publicFor`, `noStore`, `uncachedError`, `privateNoStore`,
`serverIslands`, `staticAssets`) are in `shared/cache-policy.ts`, so the
`_headers` generator can use them. Each public route's policy is in the
`policies` table in `src/lib/http.ts`, which `http.test.ts` pins string by
string. Where a route sits in front of a KV window its max-age is derived
from the loader's constant (`FRESH_SECONDS` in `guestbook-cache.ts`,
`CACHE_SECONDS` in `now-playing.ts`), so the two layers cannot drift.
`/api/spotify/top` is the exception: its KV windows run to 24h and `cached()`
serves stale past them, so the browser gets a 15-minute ceiling instead.

**Edge copies go through `src/lib/edge-cache.ts`** (`edgeCached`,
`invalidateEdge`; bound to the Worker in `edge.ts`). Cloudflare does not
CDN-cache a Worker's responses on `cache-control` alone, so the routes that
need it (files search, guestbook list, now-playing) keep one copy per colo in
the Cache API. It rebuilds a hit, because a cached Response's headers are
immutable and the middleware writes to them, and never stores a rejection,
a non-2xx, or an answer its producer sent `no-store` or `private` (that one
goes out with its own `cache-control`), so a producer must send no
`cache-control` of its own. Keep cache names and key URLs stable: changing either orphans every
copy until it expires. The Cache API is per colo, so `invalidateEdge` clears
only the colo the write ran in; elsewhere a copy lives out its max-age.

**A guestbook write drops both layers.** `invalidate(origin, removed?)` in
`src/lib/guestbook.ts` clears page 1 and the totals in KV, and this colo's
edge copy of page 1 and of the deep page a deleted entry sat on (found with
one count in D1). Later pages need nothing: their cursors move with the rows,
so their keys change. A copy keyed by a cursor from before an earlier write is
missed, and other colos aren't reached at all, so a deleted entry can still
show for up to `FRESH_SECONDS`.

**Server-island props are encrypted into the `?e=` query parameter**, so they
are part of the cache key. Passing volatile data in makes the island URL change
with the data and defeats caching. `GuestbookMapIsland` fetches its own stats
for this reason.

**Now-playing freshness lives in `src/lib/now-playing-state.ts`.** The colo
cache, its age stamp, the progress advance and the fallback chain (live, then
last played, then stored) are all there, bound to the Worker by
`now-playing-server.ts`. The payload type and every timing the client depends
on are in `now-playing.ts`, which `NowPlaying.tsx` imports, so it must stay
free of runtime imports. The tests assert the client's timings against the
cache window. The widget stops polling after 30 minutes without interaction
(`AWAY_AFTER_MS`), because an idle visible page with nothing playing keeps
spending a Spotify quota shared with music-warehouse and the Android app.

**`scripts/verify-headers.ts` runs as part of `npm run build`** and fails it if
`dist/client/_headers` is missing or stale. Prerendered pages never reach the
middleware, so that file is their only source of security headers.

### Skeletons

**A fallback is the loaded markup with its data missing, not a sketch of it.**
Same containers, row counts and type classes; static labels as real text; a
value as a `placeholder-text` bar inside a line carrying the loaded text's
classes (a fixed-height box never matches a line's height). A line that
wraps with its content is sample text made transparent on `placeholder-ghost`,
so it wraps where the real one will. `placeholder-block` is for boxes only
(art, maps, charts). Where a component can, it draws its own skeleton
(`pending` on `Contributions`, `Repos`; no `value` on `Figure`) and the page passes that as the
fallback, so the two cannot drift. A `pending` render must not fetch: it is
prerendered. Check a change by holding `/_server-islands/` and `/api/` in
Playwright and comparing each tile's height before and after release.

### Data

**Loaders must throw, not return `[]` or `null`.** `cached()` implements
stale-while-revalidate by catching the loader's rejection and keeping what it
holds. A loader that swallows its own error returns a value that looks like
success, gets written to KV, and replaces good data for the whole freshness
window.

**`cached()` and `invalidate()` are the only way into the CACHE namespace.**
`src/lib/cache.ts` binds them to KV; the logic is `createCache` in
`src/lib/swr.ts`, which takes the store, clock and `waitUntil` so its tests run
under `node --test`. Drop an entry with `invalidate(key)` rather than
`env.CACHE.delete`, so each key format lives only beside the loader that writes
it. Changing the shape of a cached value means changing its key, or new code is
served entries in the old shape: bump its version (`files:tree:1`,
`files:meta:2`, `now-svg:snapshot:v2`), or add one where there is none
(`github:*`, `guestbook:*`, where `page:1` is the page number). Tests start from
an empty store and won't catch it.

**Every outbound `fetch` needs `deadline()`** from `src/lib/upstream.ts`.
`fetch` has no timeout of its own.

**`coalesce()` must delete its map entry on both settle paths.** A retained
rejected promise replays one upstream failure to every later caller for the
isolate's lifetime.

**Every music-warehouse call goes through `warehouse` (`src/lib/warehouse.ts`).**
`read()` throws on a failed response or a schema mismatch, applies
`deadline()`, and namespaces cache keys under `warehouse:`. A read's cached
value is its schema's *output*, transforms included, so changing what a
schema transforms to means bumping its key (`recent:v6`), or stale entries
in the old shape reach new code. The read definitions live in
`src/lib/spotify-reads.ts`, free of `cloudflare:workers`, so tests drive them
through `createWarehouse` with a fake `fetch`. The site only reads: it holds no
token that can start playback (ADR-0100). `getNowPlaying()` throws on a
bad shape too; `src/lib/now-playing-state.ts` alone turns that into "not
playing".

**Do not renumber or delete `migrations/0002`.** `d1_migrations` records
applied migrations by *name*, so the file stays under its own and holds no
rows (ADR-0099).

### File previews

**Mediabunny never decodes on the Worker.** Workers have no WebCodecs.
`src/lib/media-meta.ts` demuxes only (no sinks, no `Conversion`), through a
`CustomSource` of ranged R2 reads capped by `READ_BUDGET`. Decoding lives in
`src/lib/media-preview.ts`, which `src/components/files/client.ts` loads with `import()` so
Mediabunny stays out of the page bundle. Import from it, never from `mediabunny`
directly in a component, or the chunk boundary goes.

**No `blob:` grant, and adding one would not be enough.** The read paths spawn
no Workers. Mediabunny does spawn `blob:` Workers for `CanvasSink`'s
`alpha: true` and for anything that encodes (`Output`, `Conversion`). That
needs `worker-src blob:` in *both* policies (see the CSP note above).
In-memory previews are `data:` URLs for the same reason.

**A thumb belongs to one upload of its source.** `/api/files/thumbs` stamps
every `.thumbs/<key>.<kind>` with the source's upload time (`source-uploaded`
custom metadata). Only thumbs whose stamp matches the object's current upload
time count, so a re-upload under the same key falls back to in-browser
generation instead of showing the old file's frames. Targets are derived
server-side from the source key; the client never names a path.

**Metadata is cached per key and upload time, and never expires in practice.**
Over-budget files are cached as `{ supported: false }` because that is a
property of the file. Every other failure must rethrow, per "loaders must
throw". Thumbs presence is cached separately for an hour, and the upload route
deletes that entry.

### File visibility

**Each folder is `listed`, `unlisted` or `private`** (`file_visibility` in D1,
logic in `shared/visibility.ts`). A folder without a row inherits from its
nearest ancestor; the root's row is the default, `unlisted`, so a new upload
folder is never shown until chosen. The owner sets them from the /files
browser.

**upload.rcn.sh is a Worker (`workers/upload`), not R2 public access.** It is
the only thing standing between a private key and the internet. Re-enabling
the bucket's public domain or r2.dev URL bypasses every private folder at once.
It refuses private keys, `.thumbs/` of private sources, and every other dot
path. Deploy it with `npm run deploy:upload`; `npm run deploy` does not.

**Who may read a key is decided once, by `decideRead` (`shared/visibility.ts`).**
upload.rcn.sh, `/api/files/download` and `/api/files/meta` all call it, so
they refuse the same keys in the same order: no object named (400), a dot path
(404), unreadable rules (503), then a private file for anyone but the owner
(404, as missing, so existence is never confirmed). A thumb answers to its
source. The site reaches it as `canRead` on a bucket view; a new route that
serves bucket bytes must too. Key and prefix shapes (`objectKey`,
`folderPrefix`, the hidden-segment rule, `THUMBS_PREFIX`) live in
`shared/bucket-keys.ts` and nowhere else.

**Both readers of bucket bytes read through `readObject` (`shared/bucket-http.ts`)**,
which decides conditions, `If-Range` and Range for both (304, 412, 200, 206
or 416; see ADR-0039). A stale `If-Range` must never yield a 206: R2 ignores
that header, so `readObject` checks it against the returned object and
refetches the whole one. `LARGEST_OBJECT` (2^43) must stay at or above R2's largest object,
or valid ranges on large files are refused or rewritten.

**Private files download through `/api/files/download`, owner only.** That
route still 404s public keys while `PUBLIC_BUCKET_URL` is set; that rule is the
route's own, not access policy. The browser picks the route per file
(`baseFor` in `src/lib/files-source.ts`), so a private file has no stored thumbs and
previews are generated in the browser.

**The site reads the bucket only through `bucket.view(reader)`**
(`src/lib/bucket.ts`): `tree()`, `listing(prefix)`, `search(q)`, `canRead(key)`,
each filtered to what that reader may see. The unfiltered tree is private to
`src/lib/bucket-view.ts` and comes out only for `view(true)`. A reader can be a
function, asked only when a decision needs it, so a public download costs no
session lookup. The logic lives in `bucket-view.ts` with the R2 listing, tree
cache and rules injected, so it tests under node.

**Islands and the home page's files figure render the visitor view only.** They are cached
publicly (see Caching), so the owner's full tree comes from
`/api/files/visibility` after hydration. They use `view(false)`, or
`publicSummary()` where the usage bar needs hidden totals: sizes, never names.
Never pass `view(true)` or an owner check into anything served publicly.

**The browser's listings come from `src/lib/files-source.ts`**, never from a
fetch in FileBrowser. It holds the whole-tree and per-folder modes, the owner
upgrade (one `/api/files/visibility` probe, which swaps in the owner's
listings and rules) and the per-file download route, with `fetch` injected so
it tests under node. It reports the probe settled exactly once, on every path,
and `src/components/files/owner-view.ts` is the only thing that lifts the
owner hold: at once unless the owner's tree went out, then as soon as nothing
on the page shows the visitors' view, with the 5s timer as the floor. Lifting
it while an island still shows that view flashes it at the owner.
`holdOwnerViewOnFiles`, registered by `Layout` in every document, starts the
hold, since it must run before hydration: on the first soft navigation into
/files the page's own script would load after the islands.

**Rules fail closed.** `rulesLoader` (`shared/visibility.ts`) throws rather
than returning `{}`, and an unknown stored value reads as `private`. Both
Workers build their loader from it (drizzle in the site, raw D1 in
upload.rcn.sh), so both trust their copy for `RULES_FRESH_MS` (10s) and a
change lands everywhere within that. The search edge cache is keyed on
`rulesVersion()`, so it does not lag. The FilesRoot island can show a
just-hidden folder's names until its edge copy expires (`s-maxage=300`), but
private bytes are refused at once. Renaming a `file_visibility` column means
changing the SQL in `workers/upload/src/handler.ts` and deploying both Workers:
nothing typechecks it, and a failed read is a 503 for every file.

### Owner

**Every owner check goes through `src/lib/owner.ts`.** `requireOwner(context,
{ refuse, sameOrigin })` returns the refusal, or null for the owner;
`identify(context)` answers without refusing, for routes that serve both.
Never check `isOwner` in a route. The guestbook's signer session is not an owner check, so `api/guestbook/{sign,signer,delete}.ts` call `getSession` directly. The refusal styles keep
existence private: `not-found`/`not-found-json` match the route's own 404, so
download and meta never confirm a private key exists. Writes pass
`sameOrigin: true` (see `src/lib/csrf.ts`). The decisions live in
`owner-guard.ts` with the session lookup injected, so they test under node.

**An owner response is `private, no-store` whatever the route sets.** The
guard marks `locals.owner` and the middleware stamps the header from it.

**The owner hint cookie lives and dies with the session cookie.**
`writeSessionCookie` (`src/lib/session-cookie.ts`) is the session cookie's
only writer and sets or clears the hint with the same expiry, so a session
extended in `getSession` extends the hint too. `getSession` also restores a
missing hint for the owner, and any refusal deletes a stale one. Scripts read
it through `hasOwnerHint()` (`src/lib/owner-hint.ts`), which holds the one
name: the /files hold (`owner-view.ts`), the blog edit links, and the player,
which drops a private file's saved playback without it. It is a hint, not a permission: nothing is granted on it.

**Expired sessions are swept by a daily Cron Trigger**, not by requests.
`wrangler.jsonc`'s `main` is `src/worker.ts`, which wraps the adapter's
`@astrojs/cloudflare/entrypoints/server` fetch and adds `scheduled`
(`scheduledHandler` in `src/lib/scheduled.ts`); any other Worker handler goes
there too. Drop `main` and the adapter's default entry takes over, silently
without `scheduled`.

### Blog editor

**`/blog/edit` commits to `main`; it does not write to the site.** Saves go
through the GitHub Contents API (`src/lib/blog-repo.ts`) with the
`BLOG_REPO_TOKEN` secret, a fine-grained PAT that should hold Contents: write on
this repo and nothing else. The owner guard is the only thing gating who can
use it, so it must stay on both the page and `/api/blog/post`. Posts go live through Workers Builds, which deploys every
push to `main`, so a saved post ships whatever else is on `main` with it.

**The frontmatter schema lives in `src/lib/post-source.ts`**, shared by
`content.config.ts` and the editor, so the editor refuses what the build
would. A field added to one place only means a commit that breaks the deploy.
`post-slug.ts` stays dependency-free because the editor bundles it.

**Edit links on prerendered pages come from the owner hint cookie** (see
Owner), so visitors don't each pay for a Worker call. The links lead to pages
that check the session.

**Sign-in's `?next=` goes through `returnPath()`** on the way in and again on
the way out, since the cookie comes back from the browser. Loosening it turns
`/api/auth/login` into an open redirect.

**Set `data-astro-prefetch="false"` on every link to `/api/auth/login`.**
Astro's `prefetchAll` is on and every GET sets a new OAuth state cookie.
A late prefetch can overwrite the cookie and cause sign-in to fail with
`?error=state`.

**The preview is sanitised (`renderSafePreview`).** Posts may carry raw HTML,
and the preview renders it inside the owner's session, where markup pasted
from elsewhere could act as the owner. CSP on `/blog/edit` already refuses
inline handlers; DOMPurify is the second layer. Never render
`renderPreview`'s output directly. The preview also sits outside the editor's
`<form>` (the fields join it by `form=` id): HTML parsed inside a form joins
it, so a pasted `<button>` would save, and commit, when clicked.

### Site-wide player

**One media element for the session, owned by `src/lib/player.ts`.** Created
there and never rendered, so nothing that re-renders can drop it. It lives in
the floating box (`src/components/player/MiniPlayer.astro`, in `Layout` with
`transition:persist`), or docked in the /files preview of the same file while
that is open (`useDock` in `MediaPreview.tsx`). Previews own no `<video>` or
`<audio>`: they call `play`, `toggle` and `dock`, and read `usePlayerValue()`.

**The box holds the element in a shadow root.** After every swap the router
replaces each `<video>` and `<audio>` it can find in the new body with a fresh,
paused copy (`reifyMediaElements`), persisted elements included.
`querySelectorAll` does not reach into a shadow root. The element's styles are
inline because the box's stylesheet does not either.

**A media element out of the document at the next stable state is paused.**
So docking is a ref callback (`useDock`): React removes a host and runs the
ref's cleanup in one synchronous commit, where a passive effect would run too
late.
A swap removes the old body before islands unmount, so the player takes the
element back into the box on `astro:before-swap`.

**A full load (an SSR page, a reload) resumes from `sessionStorage`.**
`rcn:player` is written on `pagehide` and read through `parseSavedPlayback`
(`player-state.ts`), which drops any media URL not from the site or
`BUCKET_ORIGIN`. A private file (the `/api/files/download` route) is dropped
too once the owner hint is gone, so signing out does not leave its name in the
box. Resuming with sound may be refused without a fresh click; it then waits
paused at the same spot.

### Palette shell

**`$` in the palette mounts a wterm terminal** (`src/lib/palette-terminal.ts`),
loaded with `import()` along with the engine and `/shell-fs.json`, so none of
it is in the page bundle. wterm hands over raw keystrokes and draws nothing
itself: `src/lib/line-editor.ts` is the readline (keys, editing, wrapped-line
redraw) and `src/lib/shell-session.ts` drives `run()`/`complete()` from
`src/lib/shell.ts`. Both are DOM-free and tested under node. Output goes
through `toTerminal()`, which strips control characters, so file contents and
bucket names cannot send escape sequences to the terminal.

**The palette's ⌘K/Ctrl+K and Escape listener is capturing.** wterm claims
Ctrl+K and Escape as input and stops their propagation, so a bubbling listener
never sees them while the terminal has focus.

**The terminal is collapsed, never `hidden`, in search mode.** wterm sizes its
grid from its element when it mounts, and a row written to a grid that later
narrows is cut, not rewrapped. Its host keeps a fixed height inside a wrapper
that collapses to `height: 0` and goes `inert`; never size `.wterm` by
percentage, which resolves against that zero.

**wterm's CSS is imported by `CommandPalette.astro`, not by the lazy module.**
CSS that arrives with an `import()` chunk is injected into `<head>` once; the
router's head swap drops it on the next soft navigation, and the cached module
never injects it again. The same holds for any lazily loaded module's CSS.

### Lattice field

**One canvas behind every page draws on the mark's triangle grid**
(`src/components/Lattice.astro`, `src/lib/lattice/field.ts`; the why is in
`DESIGN.md`). It is persisted across soft navigations, so its script runs once
per document and rebinds on `astro:after-swap`. It sits in `.lattice`, an absolute
sheet over the whole of `<body>` (which is `relative` for it), so the browser
scrolls the canvas and the text together. A canvas pinned to the viewport,
sticky or fixed, is redrawn into place a frame or more late, since scrolling
does not wait for the main thread, and its art slides against the text. The
canvas is the viewport plus `OVERSCAN` of it above and below, and `canvasTop`
(`geometry.ts`, tested) moves it only when that spare room runs low, in the
same frame as the redraw. Everything handed to the shader is in canvas px, not
viewport px. The sheet clips, so the canvas never lengthens a page. A page opts in with
`data-lattice` on one element (`cover`, `mark`, `text:…` or `svg:<selector>`),
and that element must have no background of its own: the canvas is under the
page, so a fill hides it. `page-band` and `page-hero` are transparent for this
reason.

**`tile` has no fill, so page text sits straight on the canvas.** The
pointer's light outside a field is held to the two dimmest levels for that
reason (`near * id * 0.38` in `shader.ts`); raise it and body text loses
contrast wherever the pointer is. Something that needs a surface of its own
takes `tile-link` or sets a background itself. A dense widget the light
would scramble (the contribution graph) takes `data-lattice-quiet`: the
shader draws nothing inside it, a field's picture included, and the
pointer's light thins out over half its reach as the pointer, or a
triangle, nears it. The field measures them every drawn frame and takes
the first `QUIET_MAX` (4) on the canvas.

**`page-band` (`global.css`) breaks out of the page frame by `--page-w`**, the
viewport without its scrollbar, which TopBar publishes beside `--header-h`;
`100vw` would include the scrollbar gutter. It must be a direct child of the
page's `bento` grid, and nothing may share its row. The field reads the frame's
width from `--container-page` (`global.css`) when it resizes, so the frame is
set there and nowhere else.

**An `svg:` picture is rebuilt from the shapes' `data-level` (0 to 4) alone**
(`svgPicture` in `field.ts`): the page's own fills, classes and strokes are
dropped. The guestbook map (`GuestbookMapIsland.astro`) sets the levels, and it
arrives in a server island, so the field waits for the selector to match.

**The mark is drawn exactly only when it lands on lattice vertices.**
`placeMark` (`lattice/geometry.ts`, tested) picks a whole number of cells per
triangle and a top row whose parity matches it. Position it any other way and
the mark comes out as scattered triangles.

**A cover's pipeline is `lattice/cover.ts`, then the shader.** The tone
curve (`tone.ts`: percentiles, then a mean-seeking gamma) is measured once
per cover on a fixed 72px copy (`coverTone`) and applied to a texture sized
to the lattice (`drawCover` at `coverTexels`: four texels to a triangle's
side), redrawn whenever the cover's rect or the cell changes. Measure the
curve on the texture itself and the picture shifts tone on every resize. The
shader reads a cover at nine equal-area points per triangle
(`triangleTaps(3)`, `geometry.ts`), so a stray pixel cannot decide a
triangle; a fixed-size texture would make the taps skip or blur. Glyphs keep
the single centre read: their edges are lattice edges, and averaging would
grey them. The dissolve's darkest-first rank uses that same averaged,
tone-mapped `lum`, so a triangle is kept on the brightness it is drawn with.
The tone target, the dissolve band (`COVER_GONE_X`, `COVER_SOLID_X`) and the
dither amplitude (`COVER_DITHER`) were tuned together against real covers:
change one and look at a dark sleeve, Trench and the home name again.

**A title band's cover is a strip, not a square** (`/music` from 768px up;
`placeCover`'s `band` layout, chosen for a `page-band` host only, so a
short home hero keeps the `compact` square). The texture stays square: the square is grown
to `1 / BAND_COVER_SHOWN` of the band's height and centred, so the band's own
top and bottom crop it, and its far edge sits on the page frame. The shader
gives it its own dissolve (`BAND_GONE_X`, `BAND_SOLID_X`, on `uBand`), no
fade at the foot, and nothing past its edge. A phone's band has room
for the whole square instead (`square`): top corner, above the foot row of
links or figures, only a sliver of its near edge thinned (`uWhole`). The foot
row carries `data-lattice-foot` and is measured every drawn frame
(`footDepth`), so a cover band without the mark keeps no room for it. A phone's
home cover runs edge to edge a header's inset below the top and thins out
over its lower quarter (`COVER_SOLID_Y`, `COVER_GONE_Y`); the hero's
`padding-top` starts the name there, so change them together.

**The cover reaches the field through `lattice-source.ts`**, published by
`NowPlaying.tsx`. It is loaded with `crossOrigin`, since its pixels go into a
texture, so a cover host must answer with CORS as well as being in `img-src`.

**Once a page load the home field opens on the mark before the cover.**
Only a field marked `data-lattice-intro` (the home hero) has it, so landing
on `/music` neither holds its band nor spends the intro.
`startIntro` (`field.ts`) holds the mark for `MARK_INTRO_MS` (2.5s) from the
page's arrival, loading the cover underneath, then sweeps to it. It plays
once per document (`introPlayed`, since the field outlives soft
navigations): a reload plays it again, coming back by a link does not.
Reduced motion or Live updates off skip it.

**Dev has two query parameters for the field**, both behind
`import.meta.env.DEV` and compiled out of production. `?cover=<image url>`
draws that cover and holds it against the now-playing widget, since local
dev has no warehouse token. `?cell=<px>` draws the home field on triangles of
that side, to compare cell sizes; the pointer's reach is set in px
(`POINTER_REACH` in `field.ts`), so its light keeps its size on screen.

**A cover is ordered-dithered; a glyph never is.** Each triangle's level is
`floor(lum * 5 + (t - 0.5) * COVER_DITHER)` with `t` from a 4x4 Bayer matrix on the lattice
cells, up and down triangles half a cycle apart (`threshold` in `shader.ts`),
so the five levels show the tones between them. It is fixed per triangle, so
nothing shimmers. The idle breath is kept out of a cover's level and
modulates its colour instead: added to `lum` it is a moving random dither
that scrambles the ordered one and flips scattered triangles every second.
The pointer still adds to `lum`. Glyph pictures (`mark`,
`text:`, `svg:`) keep `floor(lum * 4.999)`, lit or not.

**The five levels are read from the palette's custom properties** at start,
the same ones its `[data-level]` rules mix for the contribution graph and the
home swatches, so change the colours in `global.css` and nowhere else. Keep
them, and `--color-base` (the page wipe's), six-digit hex: `rgb()`
(`lattice/program.ts`) misreads anything else.

**A moving pointer uncovers the lattice anywhere on the page**, in the
margins and gaps the tiles leave. Then the whole viewport is shaded, so it
lasts only `POINTER_LINGER_MS` past the last movement; never let it run at
rest.

**It is the only standing `requestAnimationFrame` loop on the site** (the page
wipe's runs only while it closes, 0.26s, and opens, 0.46s) and stops when the
field is off screen, the tab is hidden, or motion is reduced or Live updates
is off (then it draws one still frame). Keep new motion out of it unless it is
the field's own.

**The page wipe is a cover over the live page, not a view transition.**
`wipePagesIn` (`page-lifecycle.ts`, registered in `Layout`) wraps the
router's loader on `astro:before-preparation`: the cover closes over the page
being left, the swap waits for it (`COVER_CLOSE_MS`), and it opens on
`astro:after-swap`. The router's own view transition has `animation: none`
on every part (`global.css`), so it ends on its first frame. A view
transition draws the whole document as a snapshot until it ends, so nothing
can be hovered and every click lands on `<html>`; no CSS lets input through,
since the root itself is captured. Not `skipTransition()` either: the router
leaves the rejection of `ready` unhandled. Never `transition:animate` (see
CSP and the router).

**The cover is `src/lib/lattice-wipe.ts`**: a second WebGL canvas, appended
to `<html>` beside the body so a swap leaves it alone, under the header
(z 40) and `pointer-events: none`. One fragment shader finds each pixel's
triangle on the mark's grid and draws it in the page ground once its random
turn has come, so the page dissolves over the whole screen at once. Keep it
a shader: filling the triangles as 2D canvas paths stalled a good laptop.
Its `SIDE` restates the home field's `CELL_WIDE` (`lattice/field.ts`), so change
both together.
Its frame loop runs only for the length of a close or an open. A navigation
that never swaps takes the cover off after `WIPE_STUCK_MS`. Links that
`needsFullLoad` get no cover, and neither does reduced motion or a browser
without WebGL: then nothing waits.

### Branch previews

Preview URLs are off. To look at a branch, set `"preview_urls": true` in
`wrangler.jsonc` on it, then run:

```
npm run build                     # the adapter redirects wrangler to dist/server/wrangler.json,
                                  # so a stale build carries the old setting
npx wrangler triggers deploy
npx wrangler versions upload      # prints a public workers.dev URL
```

GitHub sign-in does not work there, because the OAuth callback is rcn.sh's. A
deploy from `main` turns preview URLs off again.

### Gotchas that cost time

**`build.format: "file"` makes `Astro.url.pathname` `/index.html`** at
prerender time for the home page, not `/`. `TopBar` normalises this; anything
else comparing pathnames must too. It differs from `astro dev`, so it is
invisible in development.

**`text-base` is a colour here, not a size.** The theme's `--color-base`
token wins the name, so `text-base` paints text the page background — near
invisible, and only noticed when no other `text-*` colour happens to override
it. Write the size explicitly (`text-[16px]`).

**The `rise` animation starts at opacity 0.01, not 0** (`global.css`). Chrome
does not count a fully transparent element as painted, so 0 delays LCP to the
animation's first frame.

**The wordmark keeps its own copy of `--color-ink`.** `@property` needs a
literal `initial-value` (`--wm-from` and `--wm-to` in `TopBar.astro`), so
change all three together.

**The repo is lint-clean but not format-clean.** `npm run lint` runs
`biome lint` only. Do not run `biome format --write` across the repo — it
rewrites files wholesale and buries real changes.

**The browser preview harness reports `document.hidden === true`** even with
the tab fronted, so scroll events never dispatch. Scroll-dependent logic cannot
be verified there; extract the decision and unit-test it (see
`src/lib/edge-fade.ts`).

---

## Conventions

- Code carries no comments. Put the reason in a name or a test. If a change
  could silently break something, document the risk under Maintenance above.
  Reserve ADRs for surprising decisions that are hard to reverse and involve
  a real trade-off. See [the ADR README](docs/adr/README.md) for the criteria.
  `npm run lint:comments` checks each comment against the fingerprints in
  `comments-baseline.json`. New or edited comments fail the check. After
  deleting a comment, run `npm run lint:comments:update` to remove its
  fingerprint. Use `--accept-new` only when the scanner learns a new syntax.
  The scanner ignores tool directives (`biome-ignore`, `@ts-expect-error`,
  `@vite-ignore`, `/* glsl */`). Use `/delete-comment` to clean up remaining
  comments and file a GitHub issue labelled `excuse` for each hack.
- Tests are `node --test`; no framework. Pure logic is extracted from
  components so it can be tested (`edge-fade`, `coalesce`).
- `shared/` is dependency-free TypeScript imported by the Worker and scripts.
