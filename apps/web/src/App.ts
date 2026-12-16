import { Schema } from "effect"
import { Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Dataset } from "./dev/Dataset.ts"
import { DashboardPage } from "./pages/DashboardPage.ts"

export const AppMessage = UiSchema.TaggedEnum({
  PickedDataset: { dataset: Dataset }
})

const datasets: ReadonlyArray<{ readonly dataset: Dataset; readonly label: string }> = [
  { dataset: "live", label: "Live" },
  { dataset: "first-run", label: "First run" },
  { dataset: "worst-case", label: "Worst case" }
]

export const App = Html.component({
  name: "App",
  model: Schema.Struct({ dataset: Dataset }),
  message: AppMessage
}).make({
  init: () => ({ dataset: "live" }),
  update: {
    PickedDataset: ($, { dataset }) => $.evolve({ dataset })
  },
  head: () => [Head.title("hearsay")],
  view: (h, model) =>
    h.main.class("app").children(
      h.header.class("app__header").children(
        h.h1("hearsay"),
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
      // Keyed by dataset: a new dataset mounts a fresh page, which builds the
      // Layers for it.
      DashboardPage(h, { key: model.dataset, props: { dataset: model.dataset } })
    )
})
