import { Schema } from "effect"
import { Head, Router, UiSchema } from "effect/ui"
import { Html, HtmlHead } from "effect/ui/html"
import { Dataset } from "@hearsay/core/datasets/Dataset"
import { defaultPlacement, Placement, placements } from "./placement.ts"
import { AppRoute } from "./routes.ts"
import { Workspace } from "./Workspace.ts"

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  PickedDataset: { dataset: Dataset },
  PickedPlacement: { placement: Placement }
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
  model: Schema.Struct({ route: AppRoute, dataset: Dataset, placement: Placement }),
  message: AppMessage
}).make({
  init: ($) => ({ route: $.props.route, dataset: "live", placement: defaultPlacement }),
  update: {
    ChangedRoute: ($, { route }) => $.evolve({ route }),
    PickedDataset: ($, { dataset }) => $.evolve({ dataset }),
    PickedPlacement: ($, { placement }) => $.evolve({ placement })
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route }))
  ],
  head: () => [Head.titleTemplate((title) => `${title} · hearsay`), HtmlHead.lang("en")],
  view: (h, model) =>
    h.div.class("app").children(
    Workspace(h, {
      key: model.dataset,
      props: { dataset: model.dataset, route: model.route, placement: model.placement }
    }),
    // Dev builds only: Vite replaces `import.meta.env.DEV` with `false` in
    // production, so the toggles are removed from the bundle.
    import.meta.env.DEV &&
      h.div.class("dev-bar").children(
        h.div.class("dev-toggle").attrs({ role: "group", "aria-label": "Dataset" }).children(
          datasets.map(({ dataset, label }) =>
            h.button.key(dataset)
              .attr("aria-pressed", dataset === model.dataset ? "true" : "false")
              .on("click", AppMessage.PickedDataset({ dataset }))
              .children(label)
          )
        ),
        h.div.class("dev-toggle").attrs({ role: "group", "aria-label": "Folders" }).children(
          placements.map(({ label, placement }) =>
            h.button.key(placement)
              .attr("aria-pressed", placement === model.placement ? "true" : "false")
              .on("click", AppMessage.PickedPlacement({ placement }))
              .children(label)
          )
        )
      )
    )
})
