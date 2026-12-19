import { Provider, statusPageOf } from "@hearsay/core/domain/Provider"
import { ListProviders } from "@hearsay/core/queries/ListProviders"
import { WatchProbes } from "@hearsay/core/queries/WatchProbes"
import { WatchReported } from "@hearsay/core/queries/WatchReported"
import { summarize, verdictLabels, verdictOf } from "@hearsay/core/summary"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { AppRoute } from "../routes.ts"

// One provider in the sidebar: its name and the one-word verdict. Like a
// row, it watches its own entries, which the dashboard already started.
const SidebarItem = Html.component({
  name: "SidebarItem",
  props: Schema.Struct({ provider: Provider, current: Schema.Boolean }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    reported: { query: WatchReported, args: ({ props }) => ({ page: statusPageOf(props.provider) }) },
    observed: {
      query: WatchProbes,
      args: ({ props }) => props.provider.probeUrl === undefined ? undefined : { url: props.provider.probeUrl }
    }
  }
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { current, provider } = h.props
    const verdict = verdictOf(summarize(provider, h.queries.reported, h.queries.observed))
    return h.li.children(
      h.a.class("sidebar__item", verdict === "silent" && "sidebar__item--silent")
        .attrs({
          href: AppRoute.Provider.href({ params: { id: provider.id } }),
          "aria-current": current ? "page" : undefined
        })
        .children(
          h.span.class("dot", `verdict-${verdict}`).attr("aria-hidden", "true"),
          h.span.class("sidebar__text").children(
            h.span.class("sidebar__name").attr("title", provider.name).children(provider.name),
            h.span.class("sidebar__status").children(verdictLabels[verdict])
          )
        )
    )
  }
})

export const Sidebar = Html.component({
  name: "Sidebar",
  // The provider whose page is open, if any.
  props: Schema.Struct({ current: Schema.NullOr(Schema.String) }),
  model: Schema.Null,
  message: Schema.Never,
  queries: { providers: { query: ListProviders, args: () => ({}) } }
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const providers = AsyncResult.isSuccess(h.queries.providers) ? h.queries.providers.value : []
    return h.nav.class("sidebar").attr("aria-label", "Providers").children(
      providers.length > 0 &&
        h.div.children(
          h.h2.class("sidebar__title").children("Providers"),
          h.ul.class("sidebar__section").children(
            providers.map((provider) =>
              SidebarItem(h, {
                key: provider.id,
                props: { provider, current: provider.id === h.props.current }
              })
            )
          )
        )
    )
  }
})
