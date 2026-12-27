# 0106. The now-playing contract and freshness logic are split for the bundle and tests

`src/lib/now-playing.ts` holds the payload type (`NowPlayingPayload`) and every timing (`CACHE_SECONDS`, `END_RETRY_MS`, `END_RETRIES`, `AWAY_AFTER_MS`), shared by the route and `NowPlaying.tsx`. It is bundled into the page, so it stays free of `cloudflare:workers` and of any runtime import.

The route's freshness logic lives in `src/lib/now-playing-state.ts` (`createNowPlaying`), with the edge cache, reads, clock and `waitUntil` injected and no `cloudflare:workers` import, so it tests under node; `src/lib/now-playing-server.ts` binds it to the Worker.
