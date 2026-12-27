# 0122. The music explorer renders one range on the server and fetches the rest on demand

`TopMusic` (`src/components/widgets/TopMusic.astro`) server-renders only the `long_term` range, which keeps its render to one warehouse read. `MusicExplorer` (`src/components/react/MusicExplorer.tsx`) fetches other ranges when chosen and keeps every range fetched successfully in component state; toggling back to one is instant, with no refetch, and a failed range is dropped when chosen again, so it is retried.

A range is loading exactly when it has no cached entry, so there is no separate loading state to reset. While a range loads, the last resolved range stays on screen, dimmed and with pointer events off: showing the empty state for the round trip would flash, and a click on a row about to be replaced would open the wrong item.

The island also takes an `initialFailed` flag beside the initial tracks and artists. Without it a warehouse outage arrives as two empty arrays, and the island would claim an empty listening history instead of reporting an upstream down.
