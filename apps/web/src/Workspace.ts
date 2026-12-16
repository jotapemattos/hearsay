import { SaveProvider } from "#components/ProviderDialog"
import { RetryReportedStatus } from "#components/ProviderRow"
import { RemoveProvider } from "#components/RemoveProviderDialog"
import { ListProviders } from "@hearsay/core/queries/ListProviders"
import { WatchProbes } from "@hearsay/core/queries/WatchProbes"
import { WatchReported } from "@hearsay/core/queries/WatchReported"
import { Layer, Schema } from "effect"
import { Component, Query } from "effect/ui"
import { Html } from "effect/ui/html"
import { Dataset, datasetLayer } from "@hearsay/core/datasets/Dataset"
import { AddDefaultProviders, DashboardPage } from "./pages/DashboardPage.ts"
import { ProviderPage } from "./pages/providers/ProviderPage.ts"
import { AppRoute } from "./routes.ts"

// Everything below one dataset: the routed pages and the services they share.
// `App` keys it by dataset, so a new dataset starts a fresh workspace.
const WorkspaceNoDeps = Html.component({
  name: "Workspace",
  props: Schema.Struct({ dataset: Dataset, route: AppRoute }),
  model: Schema.Null,
  message: Schema.Never
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    // Pages are keyed by path, so a new path mounts a fresh page.
    AppRoute.match(h.props.route, {
      Index: (route) => DashboardPage(h, { key: AppRoute.printPath(route) }),
      Provider: (route) => ProviderPage(h, { key: AppRoute.printPath(route), props: { id: route.params.id } }),
      NotFound: () =>
        h.section.class("empty").children(
          h.h2("Page not found"),
          h.a.attr("href", AppRoute.Index.href()).children("Back to all providers")
        )
    })
})

// Built once per workspace, from props at mount. The services hold state that
// both pages share: the provider list, the query cache with its open poll
// streams, and the timelines those streams record into. Provided here, above
// both pages, moving from the dashboard to a provider and back keeps every
// stream and every sample. Provided by each page instead, each would build
// its own copy and poll on its own.
export const Workspace = WorkspaceNoDeps.pipe(
  Component.provide((props: { readonly dataset: Dataset; readonly route: AppRoute }) =>
    Layer.mergeAll(
      ListProviders.layer,
      WatchReported.layer,
      WatchProbes.layer,
      AddDefaultProviders.layer,
      RetryReportedStatus.layer,
      SaveProvider.layer,
      RemoveProvider.layer
    ).pipe(Layer.provideMerge(Layer.merge(datasetLayer(props.dataset), Query.layer())))
  )
)
