import { Schema } from "effect"
import { Head, Router, UiSchema } from "effect/ui"
import { Html, HtmlHead } from "effect/ui/html"
import { Dataset } from "@hearsay/core/datasets/Dataset"
import { AppRoute } from "./routes.ts"
import { Workspace } from "./Workspace.ts"

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  PickedDataset: { dataset: Dataset }
})

const datasets: ReadonlyArray<{ readonly dataset: Dataset; readonly label: string }> = [
  { dataset: "live", label: "Live" },
  { dataset: "first-run", label: "First run" },
  { dataset: "worst-case", label: "Worst case" }
]

export const App = Html.component({
  name: "App",
  // The first route arrives through props and every later one as a message,
  // so navigation shows up in the message log.
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Struct({ route: AppRoute, dataset: Dataset }),
  message: AppMessage
}).make({
  init: ($) => ({ route: $.props.route, dataset: "live" }),
  update: {
    ChangedRoute: ($, { route }) => $.evolve({ route }),
    PickedDataset: ($, { dataset }) => $.evolve({ dataset })
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route }))
  ],
  head: () => [Head.titleTemplate((title) => `${title} · hearsay`), HtmlHead.lang("en")],
  view: (h, model) =>
    h.main.class("app").children(
      h.header.class("app__header").children(
        h.h1(h.a.attr("href", AppRoute.Index.href()).children("hearsay")),
        h.p("Is it me, or is it them?"),
        // Dev builds only: Vite replaces `import.meta.env.DEV` with `false`
        // in production, so the toggle is removed from the bundle.
        import.meta.env.DEV &&
          h.div.class("dev-toggle").attrs({ role: "group", "aria-label": "Dataset" }).children(
            datasets.map(({ dataset, label }) =>
              h.button.key(dataset)
                .attr("aria-pressed", dataset === model.dataset ? "true" : "false")
                .on("click", AppMessage.PickedDataset({ dataset }))
                .children(label)
            )
          )
      ),
      Workspace(h, { key: model.dataset, props: { dataset: model.dataset, route: model.route } })
    )
})
