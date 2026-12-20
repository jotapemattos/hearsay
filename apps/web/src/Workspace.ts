import { LogoMark } from "#components/Logo"
import { ExportProviders, ImportProviders, ProviderBackup } from "#components/ProviderBackup"
import { ProviderDialog, SaveProvider } from "#components/ProviderDialog"
import { RemoveProvider } from "#components/RemoveProviderDialog"
import { Sidebar } from "#components/Sidebar"
import { Dataset } from "@hearsay/core/datasets/Dataset"
import { ListProviders } from "@hearsay/core/queries/ListProviders"
import { workspaceLayer } from "@hearsay/core/workspace"
import { count, intervalLabel } from "@hearsay/core/format"
import { probeInterval } from "@hearsay/core/queries/WatchProbes"
import { Array, Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Component } from "effect/ui"
import { Html } from "effect/ui/html"
import { AddDefaultProviders, DashboardPage } from "./pages/DashboardPage.ts"
import { ProviderPage } from "./pages/providers/ProviderPage.ts"
import { AppRoute } from "./routes.ts"

// Everything below one dataset: the shell, the routed pages and the services
// they share. `App` keys it by dataset, so a new dataset starts a fresh
// workspace.
const WorkspaceNoDeps = Html.component({
  name: "Workspace",
  props: Schema.Struct({ dataset: Dataset, route: AppRoute }),
  model: Schema.Null,
  message: Schema.Never,
  queries: { providers: { query: ListProviders, args: () => ({}) } }
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const providers = AsyncResult.isSuccess(h.queries.providers) ? h.queries.providers.value : []
    const current = h.props.route._tag === "Provider" ? h.props.route.params.id : null
    return h.div.class("shell").children(
      // The top bar spans the window; its contents line up with the page's
      // column below.
      h.header.class("topbar").children(
        h.div.class("topbar__inner").children(
          h.a.class("logo").attr("href", AppRoute.Index.href()).children(LogoMark(h), "hearsay"),
          providers.length > 0 &&
            h.p.class("topbar__live").children(
              h.span.class("live-dot").attr("aria-hidden", "true"),
              h.span.class("mono").children(
                `Watching ${count(providers.length, "provider")} · every ${intervalLabel(probeInterval)}`
              )
            ),
          h.div.class("topbar__actions").children(
            ProviderBackup(h, { key: "backup", props: { count: providers.length } }),
            // The list refetches by itself once saved: `SaveProvider`
            // invalidates it.
            ProviderDialog(h, {
              key: "add-provider",
              props: { provider: null, groups: Array.dedupe(providers.map((provider) => provider.group)) },
              onEmit: { Saved: () => undefined }
            })
          )
        )
      ),
      // The room: every provider, filed in folders by group, as a strip of
      // cards under the top bar on every page. It stays mounted across
      // navigation, so an open folder stays open.
      providers.length > 0 &&
        h.div.class("room").children(
          Sidebar(h, { props: { current } }),
          h.ul.class("room__legend").attr("aria-hidden", "true").children(
            ([["operational", "fine"], ["degraded", "trouble"], ["outage", "down"], ["silent", "silent"]] as const)
              .map(([verdict, label]) =>
                h.li.key(verdict).children(h.span.class("dot", "dot--small", `verdict-${verdict}`), label)
              )
          )
        ),
      h.main.class("page").children(
        // Pages are keyed by path, so a new path mounts a fresh page.
        AppRoute.match(h.props.route, {
          Index: (route) => DashboardPage(h, { key: AppRoute.printPath(route) }),
          Provider: (route) => ProviderPage(h, { key: AppRoute.printPath(route), props: { id: route.params.id } }),
          NotFound: () =>
            h.section.class("band", "empty").children(
              h.h2("Page not found"),
              h.a.attr("href", AppRoute.Index.href()).children("Back to all providers")
            )
        })
      )
    )
  }
})

// Built once per workspace, from props at mount: the shared services and
// queries from `workspaceLayer`, and the web's own Commands on top.
export const Workspace = WorkspaceNoDeps.pipe(
  Component.provide((props: { readonly dataset: Dataset; readonly route: AppRoute }) =>
    Layer.mergeAll(
      AddDefaultProviders.layer,
      SaveProvider.layer,
      RemoveProvider.layer,
      ExportProviders.layer,
      ImportProviders.layer
    ).pipe(
      Layer.provideMerge(workspaceLayer(props.dataset))
    )
  )
)
