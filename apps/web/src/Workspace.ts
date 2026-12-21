import { LogoMark } from "#components/Logo"
import { ExportProviders, ImportProviders, ProviderBackup } from "#components/ProviderBackup"
import { ProviderDialog, SaveProvider } from "#components/ProviderDialog"
import { RemoveProvider } from "#components/RemoveProviderDialog"
import { ChevronIcon, FolderIcon, Sidebar } from "#components/Sidebar"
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
import { Placement } from "./placement.ts"
import { AppRoute } from "./routes.ts"

// Everything below one dataset: the shell, the routed pages and the services
// they share. `App` keys it by dataset, so a new dataset starts a fresh
// workspace.
const WorkspaceNoDeps = Html.component({
  name: "Workspace",
  props: Schema.Struct({ dataset: Dataset, route: AppRoute, placement: Placement }),
  model: Schema.Null,
  message: Schema.Never,
  queries: { providers: { query: ListProviders, args: () => ({}) } }
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const providers = AsyncResult.isSuccess(h.queries.providers) ? h.queries.providers.value : []
    const current = h.props.route._tag === "Provider" ? h.props.route.params.id : null
    const menuId = h.id("folders")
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
          // The "Top bar menu" placement: the folders behind one button, in a
          // native popover that closes on Escape or a click outside. Keyed by
          // path, so following a link inside opens the next page with it shut.
          h.props.placement === "menu" && providers.length > 0 &&
            h.button.class("topbar__menu").attrs({ type: "button", popovertarget: menuId, "aria-label": "Providers" }).children(
              FolderIcon(h, false),
              h.span.class("topbar__menu-label").children("Providers"),
              ChevronIcon(h)
            ),
          h.props.placement === "menu" && providers.length > 0 &&
            h.div.key(AppRoute.printPath(h.props.route)).class("menu").attrs({ id: menuId, popover: "auto" }).children(
              Sidebar(h, { props: { current } }),
              h.ul.class("menu__legend").attr("aria-hidden", "true").children(
                ([["operational", "fine"], ["degraded", "trouble"], ["outage", "down"], ["silent", "silent"]] as const)
                  .map(([verdict, label]) =>
                    h.li.key(verdict).children(h.span.class("dot", "dot--small", `verdict-${verdict}`), label)
                  )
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
      h.main.class("page").children(
        // Pages are keyed by path, so a new path mounts a fresh page.
        AppRoute.match(h.props.route, {
          Index: (route) =>
            DashboardPage(h, { key: AppRoute.printPath(route), props: { placement: h.props.placement } }),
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
  Component.provide((props: { readonly dataset: Dataset; readonly route: AppRoute; readonly placement: Placement }) =>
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
