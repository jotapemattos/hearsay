import { SaveProvider } from "#components/ProviderDialog"
import { RemoveProvider } from "#components/RemoveProviderDialog"
import { Dataset } from "@hearsay/core/datasets/Dataset"
import { workspaceLayer } from "@hearsay/core/workspace"
import { Layer, Schema } from "effect"
import { Component } from "effect/ui"
import { Html } from "effect/ui/html"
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

// Built once per workspace, from props at mount: the shared services and
// queries from `workspaceLayer`, and the web's own Commands on top.
export const Workspace = WorkspaceNoDeps.pipe(
  Component.provide((props: { readonly dataset: Dataset; readonly route: AppRoute }) =>
    Layer.mergeAll(AddDefaultProviders.layer, SaveProvider.layer, RemoveProvider.layer).pipe(
      Layer.provideMerge(workspaceLayer(props.dataset))
    )
  )
)
