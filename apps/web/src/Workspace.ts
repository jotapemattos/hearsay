import { Footer } from "#components/Footer"
import { LogoMark } from "#components/Logo"
import { ExportProviders } from "#components/ExportDialog"
import { ImportProviders, ProviderBackup } from "#components/ProviderBackup"
import { ProviderDialog, SaveProvider } from "#components/ProviderDialog"
import { RemoveProvider } from "#components/RemoveProviderDialog"
import { AddStarterProviders } from "#components/StarterPicker"
import { Dataset } from "@hearsay/core/datasets/Dataset"
import { UnsavedProviders } from "@hearsay/core/providers/services/ProviderStore"
import { groupsOf } from "@hearsay/core/domain/Provider"
import { ListProviders } from "@hearsay/core/queries/ListProviders"
import { workspaceLayer } from "@hearsay/core/workspace"
import { count, intervalLabel } from "@hearsay/core/format"
import { probeInterval } from "@hearsay/core/queries/WatchProbes"
import { Effect, Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { DashboardPage, StartOver } from "./pages/DashboardPage.ts"
import { ProviderPage } from "./pages/providers/ProviderPage.ts"
import { AppRoute } from "./routes.ts"

export const WorkspaceMessage = UiSchema.TaggedEnum({ FoundList: {} })

// Everything below one dataset: the shell, the routed pages and the services
// they share. `App` keys it by dataset, so a new dataset starts a fresh
// workspace.
const WorkspaceNoDeps = Html.component({
  name: "Workspace",
  props: Schema.Struct({ dataset: Dataset, route: AppRoute }),
  // Whether there has been a list, even one that couldn't be read. It outlives
  // the pages, so the dashboard can tell a list just emptied from a first visit.
  model: Schema.Struct({ hadList: Schema.Boolean }),
  message: WorkspaceMessage,
  queries: {
    providers: {
      query: ListProviders,
      args: () => ({}),
      onChange: (result) =>
        AsyncResult.isFailure(result) || (AsyncResult.isSuccess(result) && result.value.length > 0)
          ? WorkspaceMessage.FoundList()
          : undefined
    }
  }
}).make({
  init: () => ({ hadList: false }),
  update: {
    FoundList: ($) => $.model.hadList ? $.model : $.evolve({ hadList: true })
  },
  view: (h, model) => {
    const providers = AsyncResult.isSuccess(h.queries.providers) ? h.queries.providers.value : []
    // With nothing on the list the dashboard itself offers adding and
    // importing, so the top bar doesn't repeat them.
    const emptyList = AsyncResult.isSuccess(h.queries.providers) && providers.length === 0
    const firstRun = h.props.route._tag === "Index" && emptyList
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
          !firstRun && h.div.class("topbar__actions").children(
            ProviderBackup(h, { key: "backup", props: { providers } }),
            // The list refetches by itself once saved: `SaveProvider`
            // invalidates it.
            ProviderDialog(h, {
              key: "add-provider",
              props: { provider: null, groups: groupsOf(providers) },
              onEmit: { Saved: () => undefined }
            })
          )
        )
      ),
      h.main.class("page").children(
        // Pages are keyed by path, so a new path mounts a fresh page.
        AppRoute.match(h.props.route, {
          Index: (route) => DashboardPage(h, { key: AppRoute.printPath(route), props: { hadList: model.hadList } }),
          Provider: (route) => ProviderPage(h, { key: AppRoute.printPath(route), props: { id: route.params.id } }),
          NotFound: () =>
            h.section.class("band", "empty").children(
              h.h2("Page not found"),
              h.a.attr("href", AppRoute.Index.href()).children("Back to all providers")
            )
        })
      ),
      Footer(h, { key: "footer", props: { providers, emptyList } })
    )
  }
})

// Built once per workspace, from props at mount: the shared services and
// queries from `workspaceLayer`, and the web's own Commands on top.
export const Workspace = WorkspaceNoDeps.pipe(
  Component.provide((props: { readonly dataset: Dataset; readonly route: AppRoute }) =>
    Layer.mergeAll(
      StartOver.layer,
      SaveProvider.layer,
      AddStarterProviders.layer,
      RemoveProvider.layer,
      ExportProviders.layer,
      ImportProviders.layer
    ).pipe(
      Layer.provideMerge(workspaceLayer(props.dataset)),
      // A first visit starts with nothing on the list.
      Layer.provide(Layer.succeed(UnsavedProviders, Effect.succeed([])))
    )
  )
)
