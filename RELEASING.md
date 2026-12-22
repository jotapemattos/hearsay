# Releasing

Only the terminal app has releases. The web app deploys from `main` by itself once CI passes.

## Release a version

1. In a pull request, bump `version` in `apps/tui/package.json` and in the `apps/tui` entry of `bun.lock`. `bun install` doesn't update the lockfile entry, so edit it by hand.
2. Merge it, then tag that commit on `main` with the same version:

   ```sh
   git switch main && git pull
   git tag v0.1.2 && git push origin v0.1.2
   ```

The tag starts the [Release TUI](.github/workflows/release-tui.yml) workflow. It checks that the tag matches the version and runs lint, check and tests.

3. Approve it. The run then waits for a reviewer of the `release` environment: open it under **Actions**, click **Review deployments**, tick `release` and choose **Approve and deploy**. One approval starts both publishing jobs. Rejecting it publishes nothing. Reviewers are set in the repository's **Settings → Environments → release**.

The two jobs run side by side:

- **npm** publishes `@jotapemattos/hearsay`.
- **binaries** builds the standalone binaries and attaches them, with `SHA256SUMS`, to the GitHub Release.

## If something fails

- **One job failed:** use "Re-run failed jobs" on the run, and approve again. The jobs are independent, and the binaries job can safely run again.
- **The version is already on npm:** npm never accepts the same version twice. Bump it and tag again.
- **npm says `ENEEDAUTH` or 404:** the workflow no longer matches the trusted publisher below.

## How npm trusts the workflow

There's no npm token. npm accepts the publish through [Trusted Publishing](https://docs.npmjs.com/trusted-publishers), set on npmjs.com under the package's **Settings → Trusted Publisher**. Every field has to match exactly:

| Field | Value |
| --- | --- |
| Publisher | GitHub Actions |
| Organization or user | `jotapemattos` |
| Repository | `hearsay` |
| Workflow filename | `release-tui.yml` |
| Environment name | `release` |
| Allowed actions | `npm publish` |

The environment name is what makes the approval binding: npm refuses a copy of the workflow that leaves the environment out. Renaming the workflow file or the environment means changing it there too. A publisher that's deleted and created again expires unless it publishes within 2 days.
