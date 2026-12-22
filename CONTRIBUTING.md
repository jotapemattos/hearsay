# Contributing

Bug reports, fixes and ideas are welcome. For anything bigger than a fix, open an issue first so we can agree on it. If hearsay can't read a status page you use, open a [platform request](https://github.com/jotapemattos/hearsay/issues/new?template=platform-request.yml).

## Setup

You need [Bun](https://bun.sh) 1.3.13 or newer; CI uses 1.3.13.

```sh
git clone https://github.com/jotapemattos/hearsay.git
cd hearsay
bun install
bun run dev
```

The `.vendor/effect` submodule is optional. Nothing builds or runs from it: it's a copy of Effect's source, kept for the Effect UI guides in `ai-docs/src/90_ui/`. To read them locally (about 90 MB):

```sh
git submodule update --init --depth 1
```

## Commands

Run these from the root:

| Command | What it does |
| --- | --- |
| `bun run dev` | The web app, with a switch for the sample datasets |
| `bun run tui` | The terminal app. Add `-- --dataset worst-case` for sample data |
| `bun run check` | Type-checks every workspace |
| `bun run lint` | Runs oxlint; `bun run lint:fix` fixes what it can |
| `bun run test` | Runs every test |
| `bun run build` | Builds both apps |

## Where things go

- `packages/core`: everything that doesn't depend on a browser or a terminal, such as schemas, status page readers, the prober and queries.
- `apps/web`: the browser app.
- `apps/tui`: the terminal app.

## Conventions

- hearsay is a project for learning [Effect](https://effect.website) and Effect UI, so prefer the idiomatic way over the quick one. Effect is pinned to 4.2.1, and v3 patterns don't apply. After `bun install`, its guide is at `packages/core/node_modules/effect/CLAUDE.md`.
- Effect UI is the only UI framework, and it ships inside `effect`. Don't install `@effect/ui`.
- Anything that crosses a boundary (HTTP, form input, saved data, a component's Model and Messages) is a Schema.
- Components provide their own domain Layers with `Component.provide`. Each app's `main.ts` provides only platform Layers.
- Apps import shared code as `@hearsay/core/<path>`, and their own components as `#components/*`.

## Commits and pull requests

Commits and pull request titles follow [Conventional Commits](https://www.conventionalcommits.org), with the app as the scope when only one changes: `feat(web): …`, `fix(tui): …`, `docs: …`.

CI runs lint, check and test on every pull request. Run those and `bun run build` before you push, since CI doesn't build. Add a test when you change behaviour, and before and after screenshots when you change how something looks.

Pull requests from forks get no preview URL, because the preview needs a secret that forks can't use. That job skips itself and still passes. If it's your first contribution, the checks may wait until a maintainer approves the run.

Maintainers: see [RELEASING.md](RELEASING.md) for releases.
