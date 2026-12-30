# 0220. The full build runs weekly in its own workflow, not in CI

The full `npm run build` prerenders pages, which opens a remote connection for the `remote: true` R2 binding and reads `.dev.vars`. It therefore needs `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and the GitHub and music-warehouse secrets, none of which a pull request from a fork can be given. `astro build` is therefore not run in `.github/workflows/ci.yml`.

The build runs instead in `.github/workflows/build.yml`, which has only a `workflow_dispatch` trigger. The [actions-cron](https://github.com/rcnsh/actions-cron) Worker dispatches it weekly on Sunday at 06:00 UTC, and it can be run by hand. It has no `schedule:` trigger because GitHub starts scheduled runs 10 or more hours late, while a dispatch starts within seconds. What it catches is drift: an expired token, a provider changing a response shape, the share card generator no longer producing cards. Drift does not arrive with a commit, and finding it at `npm run deploy` is too late.

The job runs only when `github.repository == 'rcnsh/website'`. Forks have none of the secrets, so a run dispatched on a fork would only ever be a red cross nobody can fix.

## Consequences

A run that never starts (the Worker down, its GitHub token expired or revoked) is silent from inside the repo, so the workflow reports to a healthchecks.io check (`HC_BUILD_URL`), which alerts when no run happens.
