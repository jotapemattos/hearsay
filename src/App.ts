import { ProviderRow } from "#components/ProviderRow"
import { Schema } from "effect"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { defaultProviders } from "./providers.ts"

// The root. Each row is its own component, keyed by provider id, so one row's
// loading or failure never touches another's.
export const App = Html.component({
  name: "App",
  model: Schema.Null,
  message: Schema.Never
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title("hearsay")],
  view: (h) =>
    h.main.class("app").children(
      h.header.class("app__header").children(
        h.h1("hearsay"),
        h.p("Is it me, or is it them?")
      ),
      h.ul.class("rows").children(
        defaultProviders.map((provider) =>
          ProviderRow(h, { key: provider.id, props: { provider } })
        )
      )
    )
})
