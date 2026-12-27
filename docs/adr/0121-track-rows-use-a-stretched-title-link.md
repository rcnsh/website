# 0121. Track rows use a stretched title link

A row in a music list should open the song wherever it is clicked, yet each artist link must stay separately clickable, and a link cannot sit inside a link.

Rows use a stretched title link (`after:absolute after:inset-0`, as in `src/components/music/stats/TopOverTime.astro`). In `src/components/widgets/RecentTracks.astro` the artist links are layered above the stretched title link, so the row opens the song while each artist opens on its own.

A top-over-time song gets a link only when the warehouse gave it a track id (nullish in `src/lib/music-stats.ts`); without one its title is plain text. A top track or artist in `MusicExplorer` with no Spotify URL is plain text too, with no hover state. `spotifyUrl` (`src/lib/music-stats-view.ts`) returns null for ids starting with `name:`, the placeholder carried by artists known only from the imported Spotify export. A top song's `track_id` (`src/lib/music-stats.ts`) is its most-played edition in the period, since a song can have several editions (album, single, remaster) and the link goes to the one actually played most.
