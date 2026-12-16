# hearsay

Status dashboard comparing what vendors' status pages claim with what our own probes observe. A learning project for Effect and Effect UI: prefer the idiomatic way over the quick one.

## Stack

- Bun (packages, scripts), Vite (dev server, build), TypeScript 7.
- `effect@4.2.1`, pinned exactly. Effect UI ships inside it as `effect/ui`, `effect/ui/html`, `effect/ui/kit` and `effect/ui/testing`. Don't install `@effect/ui` snapshots.
- No other UI framework.

## Docs

Read these before writing Effect or Effect UI code. They match the installed version; don't rely on Effect v3 patterns.

- `node_modules/effect/CLAUDE.md`: Effect guide and index of the Effect UI guides.
- `.vendor/effect/ai-docs/src/90_ui/`: Effect UI guides and examples. `.vendor/effect` is a submodule tracking Effect `main`, so it can be slightly ahead of 4.2.1.

## Layout

Bun workspace. `apps/web` is the browser app. A backend app (e.g. a Cloudflare Worker proxy) goes in `apps/` only once it's needed. Shared lint and TypeScript config live at the root (`tsconfig.base.json`).

## Commands

Run from the root: `bun run dev`, `bun run build`, `bun run check` (tsc in every workspace), `bun run lint` (oxlint).

## Conventions

- Inside an app, layout follows the Effect UI guides: `src/domain` (Schemas, errors), `src/queries`, `src/components`, features under `src/<feature>/services`. Import `domain`, `queries` and `components` via `#domain/*`, `#queries/*` and `#components/*`.
- Everything crossing a boundary (HTTP, form input, Model, Messages) is a Schema.
- Components provide their own domain Layers with `Component.provide`; `src/main.ts` provides only platform Layers.
