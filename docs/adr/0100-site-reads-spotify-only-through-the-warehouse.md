# 0100. The site reads Spotify only through the music-warehouse and cannot control playback

The music-warehouse holds the only Spotify grant; Spotify's own credentials live there, not in the site. The site carries no Spotify credential: it reads from the warehouse server-side, and the browser talks only to `/api/spotify/*`, so the warehouse token never reaches client JavaScript (`src/lib/spotify.ts`).

`MUSIC_WAREHOUSE_TOKEN` reaches only the warehouse's `/api/*` read routes; it cannot poll, write or start playback. The site has no play button for the owner and holds no control token: starting a song from a web page is not worth a write route and a second credential on a public site. Track titles link to Spotify instead.

Recent plays name the album or artist they were played from, never a playlist (`PUBLIC_CONTEXTS` in `src/lib/spotify-reads.ts`). Playlist names stay private, and autoplay after a playlist ends is still reported as that playlist.

`src/lib/warehouse-client.ts` is the only transport to the warehouse. The client takes its `fetch` and environment as arguments so it tests under node. `src/lib/warehouse.ts` binds it to the Worker, passing the Worker's `fetch` as an arrow wrapper, because Workers' `fetch` throws "Illegal invocation" when called as a method of another object.
