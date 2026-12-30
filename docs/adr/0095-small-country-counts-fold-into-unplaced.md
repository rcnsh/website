# 0095. Countries with fewer than three signatures fold into unplaced

The country histogram from `getStats()` (`src/lib/guestbook.ts`) is public, and the signer list is short, so a country bucket of one identifies a named person. A country with fewer than 3 signatures (`MIN_COUNTRY_COUNT`) is folded into `unplaced` in the public stats. The query groups by country, so each row is already a country's whole count. Null countries count as unplaced too: the sign route stores null for `T1`, Cloudflare's placeholder for Tor exit traffic, and for anything that is not two uppercase letters.

Entries carry no country for the same reason: `toEntry` leaves it out, so neither the page nor `/api/guestbook/list` says where a named signer was.

The map's caption (`GuestbookMapIsland.astro`) labels unplaced signatures as "without a location". The imported entries predate the country column, and saying so avoids implying they came from nowhere. The ranking tile (`src/components/widgets/GuestbookCountries.astro`) shows a line explaining the `unplaced` count, because the map's caption counts those signatures as having no location while the ranking omits them, and without the explanation the two read as contradictory.
