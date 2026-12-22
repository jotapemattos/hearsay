# hearsay

Status dashboard comparing what vendors' status pages claim with what our own probes observe. A learning project for Effect and Effect UI: prefer the idiomatic way over the quick one.

## Stack

- Bun (packages, scripts), Vite (dev server, build), TypeScript 7.
- `effect@4.2.1`, pinned exactly. Effect UI ships inside it as `effect/ui`, `effect/ui/html`, `effect/ui/kit` and `effect/ui/testing`. Don't install `@effect/ui` snapshots.
- No other UI framework.

## Docs

Read these before writing Effect or Effect UI code. They match the installed version; don't rely on Effect v3 patterns.

- `packages/core/node_modules/effect/CLAUDE.md`: Effect guide and index of the Effect UI guides.
- `.vendor/effect/ai-docs/src/90_ui/`: Effect UI guides and examples. `.vendor/effect` is a submodule tracking Effect `main`, so it can be slightly ahead of 4.2.1.

## Layout

Bun workspace. Shared lint and TypeScript config live at the root (`tsconfig.base.json`).

- `packages/core` (`@hearsay/core`): everything that imports no host: domain Schemas, status sources, the prober, timelines, the provider store, queries, formatting, the dev datasets and test fakes.
- `apps/web`: the browser app (components, pages, routes, Commands that answer with its components' messages).
- `apps/tui`: the terminal app on `@effect/ui-opentui` (screens, a `RouterStack` root, the CLI entry), published to npm as `@jotapemattos/hearsay`: `bun run build` bundles it with `@hearsay/core` and Effect into `dist/hearsay.js`, keeping only `@opentui/core` (and its per-platform native library) as a dependency. A `v*` tag runs the `Release TUI` workflow (npm publish through npm Trusted Publishing, no token, plus `bun build --compile` binaries on the GitHub Release). It saves its provider list under `$XDG_CONFIG_HOME/hearsay` (else `~/.config/hearsay`), apart from the browser's. OpenTUI asks for Bun 1.3.14+; it runs on 1.3.13 here.
- A backend app (e.g. a Cloudflare Worker proxy) goes in `apps/` only once it's needed.

## Commands

Run from the root: `bun run dev`, `bun run tui` (add `-- --dataset worst-case` or a provider id), `bun run build`, `bun run check` (tsc in every workspace), `bun run lint` (oxlint), `bun run test` (vitest in every workspace).
- Cloudflare: `apps/web/wrangler.jsonc` serves the web build as Workers static assets, with no proxy: status pages send CORS headers, and probes ask with CORS first, then `no-cors` for addresses that don't (shown as "reachable"), so the browser reads everything itself. `bun run --filter @hearsay/web worker` runs the production build under `wrangler dev`. The `Deploy web` workflow deploys main after CI passes and `Preview web` publishes a Preview per pull request; both need the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets.

## Conventions

- Layout follows the Effect UI guides: `src/domain` (Schemas, errors), `src/queries`, `src/components`, features under `src/<feature>/services`. Shared code lives in `packages/core`, where `#domain/*` and `#queries/*` resolve. Apps import it as `@hearsay/core/<path>`, and their own components via `#components/*`.
- Everything crossing a boundary (HTTP, form input, Model, Messages) is a Schema.
- Components provide their own domain Layers with `Component.provide`; `src/main.ts` provides only platform Layers.
