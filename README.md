# hearsay

Is it me, or is it them? A status dashboard that puts what vendors' status pages claim next to what our own probes observe, in the browser (`apps/web`) and in the terminal (`apps/tui`). Built on [Effect](https://effect.website) and Effect UI.

## Install the terminal app

The terminal app runs on [Bun](https://bun.sh) 1.3.13 or newer.

```sh
bunx @jotapemattos/hearsay            # run it once
bun add -g @jotapemattos/hearsay      # or install the `hearsay` command
```

No Bun? Each [GitHub Release](https://github.com/jotapemattos/hearsay/releases) carries standalone binaries for macOS (arm64, x64), Linux (x64, arm64, glibc) and Windows (x64), with Bun and OpenTUI's native library built in:

```sh
brew install jotapemattos/tap/hearsay
```

or download `hearsay-<os>-<arch>.tar.gz` (`.zip` on Windows), unpack it and put `hearsay` on your `PATH`.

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

Bump `version` in `apps/tui/package.json`, merge, then push a matching tag (`git tag v0.1.0 && git push origin v0.1.0`). The `Release TUI` workflow publishes `@jotapemattos/hearsay` to npm with provenance (it needs the `NPM_TOKEN` repository secret) and attaches the standalone binaries and `SHA256SUMS` to the GitHub Release.

## License

MIT
