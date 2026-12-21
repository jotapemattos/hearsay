import { Provider, statusPageOf } from "@hearsay/core/domain/Provider"
import { ListProviders } from "@hearsay/core/queries/ListProviders"
import { WatchProbes } from "@hearsay/core/queries/WatchProbes"
import { WatchReported } from "@hearsay/core/queries/WatchReported"
import { summarize, type Verdict, verdictLabels, verdictOf } from "@hearsay/core/summary"
import { Array, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppRoute } from "../routes.ts"

// One provider in the sidebar: its name and the one-word verdict. Like a
// row, it watches its own entries, which the dashboard already started.
const SidebarItem = Html.component({
  name: "SidebarItem",
  props: Schema.Struct({ provider: Provider, current: Schema.Boolean, index: Schema.Number }),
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
    const { current, index, provider } = h.props
    const verdict = verdictOf(summarize(provider, h.queries.reported, h.queries.observed))
    // `--i` staggers the items as their folder opens.
    return h.li.class("sidebar__entry").attr("style", `--i: ${index}`).children(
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

export const ChevronIcon = <M>(h: Html.H<M>) =>
  h.svg.class("sidebar__chevron").attrs({ width: "12", height: "12", viewBox: "0 0 12 12", "aria-hidden": "true" })
    .children(
      h.path.attrs({
        d: "M4.5 2.5L8 6l-3.5 3.5",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "1.6",
        "stroke-linecap": "round",
        "stroke-linejoin": "round"
      })
    )

// A folder, closed or open: the open one tips its front flap forward.
export const FolderIcon = <M>(h: Html.H<M>, open: boolean) =>
  h.svg.class("sidebar__folder-icon").attrs({ width: "16", height: "16", viewBox: "0 0 16 16", "aria-hidden": "true" })
    .children(
      h.path.attrs({
        d: open
          ? "M1.75 12.5V3.75a1 1 0 0 1 1-1h3.1l1.4 1.5h5a1 1 0 0 1 1 1v1.5M1.75 12.5l1.6-5.25a1 1 0 0 1 .96-.7h9.6a.75.75 0 0 1 .72.96l-1.43 4.6a.6.6 0 0 1-.57.39H1.75z"
          : "M1.75 4a1 1 0 0 1 1-1h3.1l1.4 1.5h6a1 1 0 0 1 1 1v6.75a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1V4z",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "1.3",
        "stroke-linejoin": "round"
      })
    )

const SidebarFolderMessage = UiSchema.TaggedEnum({
  ClickedFolder: {},
  OpenedProviderInside: {}
})

// How many providers a closed folder shows as dots before it counts the
// rest.
const visibleDots = 6

// One group of providers, as a folder. Closed, its header still shows a dot
// per provider, so a problem inside reads without opening it. It opens by
// itself when the open page is one of its providers.
const SidebarFolder = Html.component({
  name: "SidebarFolder",
  props: Schema.Struct({
    group: Schema.String,
    providers: Schema.Array(Provider),
    current: Schema.NullOr(Schema.String)
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: SidebarFolderMessage,
  queries: {
    // The same entries the items watch: reading them here starts nothing
    // new.
    reported: {
      queryMany: WatchReported,
      args: ({ props }) => props.providers.map((provider) => ({ page: statusPageOf(provider) }))
    },
    observed: {
      queryMany: WatchProbes,
      args: ({ props }) =>
        props.providers.flatMap((provider) => provider.probeUrl === undefined ? [] : [{ url: provider.probeUrl }])
    }
  }
}).make({
  init: ($) => ({ open: $.props.providers.some((provider) => provider.id === $.props.current) }),
  onPropsChange: (props, previous) =>
    props.current !== previous.current && props.providers.some((provider) => provider.id === props.current)
      ? SidebarFolderMessage.OpenedProviderInside()
      : undefined,
  update: {
    ClickedFolder: ($) => $.evolve({ open: !$.model.open }),
    OpenedProviderInside: ($) => $.evolve({ open: true })
  },
  view: (h, model) => {
    const { current, group, providers } = h.props
    const verdicts: ReadonlyArray<Verdict> = providers.map((provider) =>
      verdictOf(summarize(
        provider,
        h.queries.reported.find(({ args }) => args.page.statusUrl === provider.statusUrl)?.result,
        h.queries.observed.find(({ args }) => args.url === provider.probeUrl)?.result
      ))
    )
    const silent = verdicts.filter((verdict) => verdict === "silent").length
    const troubled = verdicts.filter((verdict) => !["operational", "loading"].includes(verdict)).length
    const holdsCurrent = providers.some((provider) => provider.id === current)
    const bodyId = h.id("body")
    const summary = troubled === 0
      ? `${providers.length} ${providers.length === 1 ? "provider" : "providers"}`
      : `${providers.length} providers, ${troubled} with ${troubled === 1 ? "a problem" : "problems"}`

    return h.li.class(
      "sidebar__folder",
      model.open && "sidebar__folder--open",
      silent > 0 && "sidebar__folder--silent"
    ).children(
      h.button.class("sidebar__folder-toggle", !model.open && holdsCurrent && "sidebar__folder-toggle--current")
        .attrs({
          type: "button",
          "aria-expanded": model.open ? "true" : "false",
          "aria-controls": bodyId
        })
        .on("click", SidebarFolderMessage.ClickedFolder())
        .children(
          ChevronIcon(h),
          FolderIcon(h, model.open),
          h.span.class("sidebar__folder-name").attr("title", group).children(group),
          h.span.class("visually-hidden").children(`, ${summary}`),
          // Closed: a dot per provider. Open: just the count, since the dots
          // are below. Both stay in the same cell and crossfade.
          h.span.class("sidebar__folder-aside").attr("aria-hidden", "true").children(
            h.span.class("sidebar__folder-dots").children(
              verdicts.slice(0, visibleDots).map((verdict, index) =>
                h.span.key(`${index}`).class("dot", "dot--small", `verdict-${verdict}`)
              ),
              verdicts.length > visibleDots &&
                h.span.class("sidebar__folder-more").children(`+${verdicts.length - visibleDots}`)
            ),
            h.span.class("sidebar__folder-count").children(String(providers.length))
          )
        ),
      // The body stays in the page while closed, so it can animate both
      // ways; `inert` keeps its links out of the tab order and the
      // accessibility tree.
      h.div.class("sidebar__folder-body").attrs({ id: bodyId, inert: model.open ? undefined : "" }).children(
        // The clip collapses to nothing; the list keeps its padding inside.
        h.div.class("sidebar__folder-clip").children(
          h.ul.class("sidebar__folder-items").children(
            providers.map((provider, index) =>
              SidebarItem(h, {
                key: provider.id,
                props: { provider, current: provider.id === current, index }
              })
            )
          )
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
    // Folders in the order their first provider was added, as the board's
    // group column reads.
    const groups = Array.dedupe(providers.map((provider) => provider.group))
    return h.nav.class("sidebar").attr("aria-label", "Providers").children(
      AsyncResult.isSuccess(h.queries.providers) &&
        h.div.children(
          h.h2.class("sidebar__title").children("Providers"),
          providers.length === 0
            ? h.p.class("sidebar__empty").children("None yet. Each one you add is filed into a folder here.")
            : h.ul.class("sidebar__section").children(
              groups.map((group) =>
                SidebarFolder(h, {
                  key: group,
                  props: {
                    group,
                    providers: providers.filter((provider) => provider.group === group),
                    current: h.props.current
                  }
                })
              )
            )
        )
    )
  }
})
