# 0051. Listing failures are not empty folders

A bucket failure in `/api/files/list` or `/api/files/search` arrives as a 200 JSON body with empty lists and an `error` field, so a client that checks only the status shows it as an empty folder. In `src/lib/files-source.ts` a non-OK listing response, or a body with an `error` field, throws instead of being treated as a listing.

The view tracks failed prefixes separately from loaded listings. Without that, a failed fetch renders identically to an empty folder.
