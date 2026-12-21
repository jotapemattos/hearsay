# hearsay

Is it me, or is it them? A status dashboard that puts what vendors' status pages claim next to what our own probes observe, in the browser (`apps/web`) and in the terminal (`apps/tui`). Built on [Effect](https://effect.website) and Effect UI.

## Install the terminal app

The terminal app runs on [Bun](https://bun.sh) 1.3.13 or newer.

```sh
bunx @jotapemattos/hearsay            # run it once
bun add -g @jotapemattos/hearsay      # or install the `hearsay` command
```

No Bun? Each [GitHub Release](https://github.com/jotapemattos/hearsay/releases) carries standalone binaries for macOS (arm64, x64), Linux (x64, arm64, glibc) and Windows (x64), with Bun and OpenTUI's native library built in. Download `hearsay-<os>-<arch>.tar.gz` (`.zip` on Windows), unpack it and put `hearsay` on your `PATH`.

### Use

```sh
hearsay                         # the dashboard, with your saved providers
hearsay github                  # open one provider's screen first, by id
hearsay --dataset worst-case    # every hard case, for a look around (also: first-run, live)
hearsay --help
hearsay --version
```

The provider list is saved under `$XDG_CONFIG_HOME/hearsay` (else `~/.config/hearsay`).

## Develop

```sh
bun install
bun run dev      # the web app
bun run tui      # the terminal app (add -- --dataset worst-case or a provider id)
bun run check && bun run lint && bun run test && bun run build
```

## Release the terminal app

The `Release TUI` workflow (`.github/workflows/release-tui.yml`) publishes `@jotapemattos/hearsay` to npm through [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers) (OIDC, no token or repository secret) and attaches the standalone binaries and `SHA256SUMS` to the GitHub Release.

A trusted publisher can only be added to a package that already exists, so the first version goes out by hand, once:

1. From the repo root, on an up-to-date `main`:

   ```sh
   bun install --frozen-lockfile
   (cd apps/tui && bun pm pack --destination ../..)
   npm login
   npm publish jotapemattos-hearsay-0.1.0.tgz --access public
   rm jotapemattos-hearsay-0.1.0.tgz
   ```

   `bun pm pack` builds `dist/` and rewrites `workspace:` ranges; use npm 11.5.1 or newer.

2. On npmjs.com, open the package's **Settings → Trusted Publisher**, choose **GitHub Actions** and enter owner `jotapemattos`, repository `hearsay`, workflow filename `release-tui.yml` (no environment). Under allowed actions, allow `npm publish`. The publisher expires unless it publishes successfully within 2 days, so cut the next release soon after. Optionally, set **Settings → Publishing access** to "Require two-factor authentication and disallow tokens".

3. From then on, a release is a version tag: bump `version` in `apps/tui/package.json`, merge, then push a matching tag (`git tag v0.1.1 && git push origin v0.1.1`). A tag for a version already on npm fails the npm job.

## License

MIT
