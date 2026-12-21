#!/usr/bin/env bun
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { OpenTuiHost } from "@effect/ui-opentui"
import { Dataset } from "@hearsay/core/datasets/Dataset"
import { Config, Effect, Layer, Option } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import { FetchHttpClient } from "effect/http"
import { KeyValueStore } from "effect/persistence"
import { RouterStack } from "effect/ui"
import packageJson from "../package.json" with { type: "json" }
import { App } from "./App.ts"
import { AppRoute } from "./routes.ts"

// `hearsay [provider] [--dataset live|first-run|worst-case]`. The flags and
// arguments are Schemas like any other input: a bad dataset is refused with
// the choices before anything starts.
const hearsay = Command.make(
  "hearsay",
  {
    dataset: Flag.Literals("dataset", Dataset.literals).pipe(
      Flag.withDescription("Which data to show: the real providers, an empty list, or every hard case"),
      Flag.withDefault("live")
    ),
    provider: Argument.String("provider").pipe(
      Argument.withDescription("Open this provider's screen first, by id, such as github"),
      Argument.optional
    )
  },
  ({ dataset, provider }) =>
    OpenTuiHost.run(
      App,
      Effect.map(RouterStack.props(AppRoute), ({ stack }) => ({ stack, dataset }))
    ).pipe(
      // A terminal has no address bar: the first screen comes from here.
      Effect.provide(RouterStack.layer({
        routes: AppRoute,
        url: Option.match(provider, {
          onNone: () => AppRoute.Dashboard.href(),
          onSome: (id) => AppRoute.Provider.href({ params: { id } })
        })
      }))
    )
).pipe(Command.withDescription("Is it me, or is it them? Status pages next to your own probes."))

// Where the provider list is saved: `$XDG_CONFIG_HOME/hearsay`, else
// `~/.config/hearsay`. The browser keeps its own list in `localStorage`.
const configDirectory = Config.String("XDG_CONFIG_HOME").pipe(
  Config.orElse(() => Config.String("HOME").pipe(Config.map((home) => `${home}/.config`))),
  Config.map((directory) => `${directory}/hearsay`)
)

const storage = Layer.unwrap(Effect.gen(function*() {
  return KeyValueStore.layerFileSystem(yield* configDirectory)
}))

// The platform Layers: Bun's fetch for status pages and probes, and a
// file-backed store for the providers.
hearsay.pipe(
  Command.run({ version: packageJson.version }),
  Effect.provide(Layer.mergeAll(FetchHttpClient.layer, storage).pipe(Layer.provideMerge(BunServices.layer))),
  BunRuntime.runMain
)
