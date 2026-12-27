# 0150. Stand-ins while a picture loads

While a cover loads the field keeps the cover already showing, or shows the mark if there is none (`standIn`, `src/lib/lattice/stand-in.ts`); while an `svg:` drawing loads it shows BLANK, unless an earlier version of the same drawing is up, which stays. Text whose font has not loaded shows BLANK until it has. The mark is already what "nothing playing" looks like, so it is a natural stand-in for a cover, but for a drawing it would read as the wrong picture. A redrawn drawing (a new signature on the map) keeps the old one up to avoid a blank flash.

A failed cover load falls back to the mark; a failed drawing load is ignored and the stand-in stays. The field is decoration: every page is complete without it, and the mark (or blank) is the correct fallback.

The BLANK picture's rect is at (-1e6, -1e6). A glyph picture scatters triangles around its rect, so placing blank far off the field guarantees nothing at all is drawn while a drawing is awaited.
