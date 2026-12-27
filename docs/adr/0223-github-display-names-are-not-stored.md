# 0223. GitHub display names are not stored

GitHub returns a username and a free-text display name, often a real name, when someone signs in. The site keeps the username and avatar, which the guestbook shows, and not the display name, which nothing shows. Neither `guestbook` nor `sessions` (`src/lib/db/schema.ts`) has a column for it.

Drizzle names every column of a table in a plain `select()`, so a Worker whose schema still has a column fails once that column is dropped. Migrations do not run on deploy: to drop one, ship the schema without it first, and run `npm run db:migrate:remote` once that version is live. Rolling back past such a deploy means adding the column again.
