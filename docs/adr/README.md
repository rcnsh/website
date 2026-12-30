# Architecture decision records

These records explain decisions someone might undo without knowing why we made them. [`ARCHITECTURE.md`](../../ARCHITECTURE.md) explains how the site works, [`CLAUDE.md`](../../CLAUDE.md) lists maintenance pitfalls and [`DESIGN.md`](../../DESIGN.md) explains the visual design.

## When to write an ADR

Most changes need no ADR. Record a decision only when its rationale would otherwise be lost and it meets all three criteria.

1. **Hard to reverse**: changing your mind later costs something real, such as leaked data, a broken client or hours of tuning.
2. **Surprising**: a reader would wonder why it is done this way, and might "fix" it.
3. **A real trade-off**: there was a genuine alternative, and a specific reason to refuse it.

A constant rarely needs explaining, but the trade-offs behind a carefully tuned value might. For example, [ADR-0142](0142-cell-sizes-and-pointer-reach.md) explains what went wrong when the triangles were larger or smaller.

## Adding one

Find the highest number ever used, including deleted records.

```sh
git log --diff-filter=A --name-only --format= -- 'docs/adr/[0-9][0-9][0-9][0-9]-*.md' | sort | tail -1
```

Use the next number for `NNNN-<slug>.md` and start with `# NNNN. Title`. Briefly explain the decision and its rationale in the present tense. Name the relevant files and symbols, then add the record to the index.

Update the ADR when the decision changes. Delete records that no longer meet the criteria. Git keeps their history. Never reuse their numbers.

## Index

- [0013. Cookies are always Secure and carry the __Host- prefix](0013-cookies-are-always-secure-with-the-host-prefix.md)
- [0014. State-changing routes require a same-origin Origin header](0014-state-changing-routes-require-a-same-origin-header.md)
- [0039. Both readers of bucket bytes follow R2's get semantics](0039-upload-worker-follows-r2-get-semantics.md)
- [0041. Serve downloads as inert content](0041-serve-downloads-as-inert-content.md)
- [0095. Countries with fewer than three signatures fold into unplaced](0095-small-country-counts-fold-into-unplaced.md)
- [0099. Migration 0002 keeps its name and holds no rows](0099-migration-0002-keeps-its-name-without-rows.md)
- [0100. The site reads Spotify only through the music-warehouse and cannot control playback](0100-site-reads-spotify-only-through-the-warehouse.md)
- [0142. Cell sizes and a pointer reach set in px](0142-cell-sizes-and-pointer-reach.md)
- [0145. Cover tone curve: percentile stretch and mean-seeking gamma](0145-cover-tone-curve.md)
- [0172. The blog editor previews with micromark, shows only sanitised output, and sits outside the form](0172-blog-editor-preview-is-sanitised-and-outside-the-form.md)
- [0220. The full build runs weekly in its own workflow, not in CI](0220-full-build-runs-weekly-outside-ci.md)
- [0223. GitHub display names are not stored](0223-github-display-names-are-not-stored.md)
