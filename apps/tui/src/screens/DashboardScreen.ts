import { type Provider, ProvidersTag, type ProviderStoreError, statusPageOf } from "@hearsay/core/domain/Provider"
import { looksLikeItsMe, latestReport } from "@hearsay/core/domain/Signals"
import { count, uptimeLabel } from "@hearsay/core/format"
import { defaultProviders, ProviderStore } from "@hearsay/core/providers/services/ProviderStore"
import { ListProviders } from "@hearsay/core/queries/ListProviders"
import { WatchProbes } from "@hearsay/core/queries/WatchProbes"
import { WatchReported } from "@hearsay/core/queries/WatchReported"
import { RetryReportedStatus } from "@hearsay/core/commands/RetryReportedStatus"
import { type ProviderSummary, summarize } from "@hearsay/core/summary"
import { OpenTui, OpenTuiCommand, OpenTuiSubscription } from "@effect/ui-opentui"
import { Array, Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema, type View } from "effect/ui"
import { sparkline } from "../components/blocks.ts"
import { color, toneColor } from "../components/theme.ts"
import { AppRoute } from "../routes.ts"

// Messages say what the user asked for, not which key: "up" and "k" both
// send `RequestedPrevious`.
export const DashboardScreenMessage = UiSchema.TaggedEnum({
  RequestedPrevious: {},
  RequestedNext: {},
  RequestedOpen: {},
  RequestedRetry: {},
  RequestedDefaultProviders: {},
  RequestedNewProvider: {},
  RequestedEdit: {},
  RequestedRemove: {},
  ConfirmedRemove: {},
  CancelledRemove: {},
  MeasuredList: { height: Schema.Number },
  Scrolled: {},
  SucceededAddDefaultProviders: {},
  FailedAddDefaultProviders: { message: Schema.String },
  SucceededRemoveProvider: {},
  FailedRemoveProvider: { message: Schema.String }
})
export type DashboardScreenMessage = typeof DashboardScreenMessage.Type

// The terminal's own version of the web's Command: same body, answered with
// this screen's messages.
export class AddDefaultProviders extends Command.Service<AddDefaultProviders>()(
  "providers/AddDefaultProviders",
  { success: DashboardScreenMessage, invalidates: () => [ProvidersTag] }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const store = yield* ProviderStore
      return () =>
        Effect.flatMap(defaultProviders, store.replaceAll).pipe(
          Effect.match({
            onSuccess: () => DashboardScreenMessage.SucceededAddDefaultProviders(),
            onFailure: (error) => DashboardScreenMessage.FailedAddDefaultProviders({ message: error.message })
          })
        )
    })
  )
}

// Takes a provider off the list, as the web's does. Its samples stay in
// `Timelines` under its URLs, so adding it back continues where it stopped.
export class RemoveProvider extends Command.Service<RemoveProvider>()(
  "providers/RemoveProvider",
  { args: { id: Schema.String }, success: DashboardScreenMessage, invalidates: () => [ProvidersTag] }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const store = yield* ProviderStore
      return ({ id }) =>
        store.remove(id).pipe(
          Effect.match({
            onSuccess: () => DashboardScreenMessage.SucceededRemoveProvider(),
            onFailure: (error) => DashboardScreenMessage.FailedRemoveProvider({ message: error.message })
          })
        )
    })
  )
}

const AppNavigation = Router.navigable(AppRoute)

type ProvidersResult = AsyncResult.AsyncResult<ReadonlyArray<Provider>, ProviderStoreError>

const providersOf = (result: ProvidersResult) => AsyncResult.isSuccess(result) ? result.value : []

const groupsOf = (providers: ReadonlyArray<Provider>) =>
  // Providers under no group are keyed "" and drawn without a label.
  Object.entries(Array.groupBy(providers, (provider) => provider.group ?? ""))

// Providers in the order they're drawn: by group, then as listed.
const inDrawnOrder = (providers: ReadonlyArray<Provider>) =>
  groupsOf(providers).flatMap(([, members]) => members)

// The selection is kept by id, so it survives the list refetching. An id
// that's gone, or none yet, selects the first row.
const selectedOf = (providers: ReadonlyArray<Provider>, id: string | null) =>
  providers.find((provider) => provider.id === id) ?? providers[0]

const moveSelection = (providers: ReadonlyArray<Provider>, id: string | null, by: number) => {
  const ordered = inDrawnOrder(providers)
  const current = Math.max(0, ordered.findIndex((provider) => provider.id === selectedOf(ordered, id)?.id))
  return ordered[Math.min(ordered.length - 1, Math.max(0, current + by))]?.id ?? null
}

// The line each row starts on inside the list: every group has a blank
// line above its rows, and a named one its label too.
const lineOf = (providers: ReadonlyArray<Provider>, id: string | undefined) => {
  let line = 0
  for (const [group, members] of groupsOf(providers)) {
    line += group === "" ? 1 : 2
    for (const provider of members) {
      if (provider.id === id) return line
      line += 1
    }
  }
  return 0
}

// Keeps the selected row inside a list `height` lines tall that's scrolled
// to `top`. Moving up past the top shows the group's label too.
const scrollFor = (line: number, top: number, height: number) =>
  line - 2 < top ? Math.max(0, line - 2) : line >= top + height ? line - height + 1 : top

const List = OpenTui.ref("DashboardList", "scrollbox")

const measured = (rect: Option.Option<OpenTui.Rect>) =>
  DashboardScreenMessage.MeasuredList({ height: Option.match(rect, { onNone: () => 0, onSome: ({ height }) => height }) })

const keys = [
  { key: "up", message: DashboardScreenMessage.RequestedPrevious() },
  { key: "k", message: DashboardScreenMessage.RequestedPrevious() },
  { key: "down", message: DashboardScreenMessage.RequestedNext() },
  { key: "j", message: DashboardScreenMessage.RequestedNext() },
  { key: "return", message: DashboardScreenMessage.RequestedOpen() },
  { key: "enter", message: DashboardScreenMessage.RequestedOpen() },
  { key: "r", message: DashboardScreenMessage.RequestedRetry() },
  { key: "a", message: DashboardScreenMessage.RequestedDefaultProviders() },
  { key: "n", message: DashboardScreenMessage.RequestedNewProvider() },
  { key: "e", message: DashboardScreenMessage.RequestedEdit() },
  { key: "d", message: DashboardScreenMessage.RequestedRemove() }
]

// While a removal waits for an answer, only the answer is heard.
const confirmKeys = [
  { key: "y", message: DashboardScreenMessage.ConfirmedRemove() },
  { key: "n", message: DashboardScreenMessage.CancelledRemove() }
]

// Column widths in cells, which leave the claim 23 cells in an 80-column
// terminal: enough for "All Systems Operational". Text that doesn't fit is cut with an ellipsis by OpenTUI, which
// counts wide characters (CJK, emoji) as two cells.
const widths = { marker: 2, dot: 2, name: 18, spark: 20, uptime: 5, badge: 7 }

export const DashboardScreen = OpenTui.component({
  name: "DashboardScreen",
  // Off while another screen covers this one: covered screens stay mounted,
  // and their global shortcuts would still hear every key.
  props: Schema.Struct({ active: Schema.Boolean }),
  model: Schema.Struct({
    selectedId: Schema.NullOr(Schema.String),
    problem: Schema.NullOr(Schema.String),
    scrollTop: Schema.Number,
    // The provider whose removal is being asked about.
    removing: Schema.NullOr(Schema.String)
  }),
  message: DashboardScreenMessage,
  queries: {
    providers: { query: ListProviders, args: () => ({}) },
    // The rows' entries, all watched here. Each provider's stream is shared
    // with its detail screen, so opening one starts nothing new.
    reported: {
      queryMany: WatchReported,
      args: ({ queries }) => providersOf(queries.providers).map((provider) => ({ page: statusPageOf(provider) }))
    },
    observed: {
      queryMany: WatchProbes,
      args: ({ queries }) =>
        providersOf(queries.providers).flatMap((provider) =>
          provider.probeUrl === undefined ? [] : [{ url: provider.probeUrl }]
        )
    }
  }
}).make({
  init: () => ({ selectedId: null, problem: null, scrollTop: 0, removing: null }),
  update: {
    // Moving measures the list, and `MeasuredList` scrolls it to follow.
    RequestedPrevious: ($) =>
      $.evolve({ selectedId: moveSelection(providersOf($.queries.providers), $.model.selectedId, -1) })
        .run(OpenTuiCommand.measure(List, measured)),
    RequestedNext: ($) =>
      $.evolve({ selectedId: moveSelection(providersOf($.queries.providers), $.model.selectedId, 1) })
        .run(OpenTuiCommand.measure(List, measured)),
    MeasuredList: ($, { height }) => {
      const providers = providersOf($.queries.providers)
      const line = lineOf(providers, selectedOf(inDrawnOrder(providers), $.model.selectedId)?.id)
      const scrollTop = scrollFor(line, $.model.scrollTop, height)
      // Height 0 means the list wasn't found, or has no room: leave it.
      return height <= 0 || scrollTop === $.model.scrollTop
        ? $.model
        : $.evolve({ scrollTop }).run(OpenTuiCommand.scrollTo(List, { x: 0, y: scrollTop }, () => DashboardScreenMessage.Scrolled()))
    },
    Scrolled: ($) => $.model,
    RequestedOpen: ($) => {
      const provider = selectedOf(inDrawnOrder(providersOf($.queries.providers)), $.model.selectedId)
      return provider === undefined
        ? $.model
        : $.run(AppNavigation.Provider.push({ params: { id: provider.id } }).pipe(Command.asNoop))
    },
    RequestedRetry: ($) => {
      const provider = selectedOf(inDrawnOrder(providersOf($.queries.providers)), $.model.selectedId)
      return provider === undefined ? $.model : $.run(RetryReportedStatus.make({ page: statusPageOf(provider) }))
    },
    // Only offered while the list is empty or unreadable.
    RequestedDefaultProviders: ($) => {
      const result = $.queries.providers
      return AsyncResult.isSuccess(result) && result.value.length > 0
        ? $.model
        : $.evolve({ problem: null }).run(AddDefaultProviders.make({}))
    },
    SucceededAddDefaultProviders: ($) => $.model,
    FailedAddDefaultProviders: ($, { message }) => $.evolve({ problem: message }),
    RequestedNewProvider: ($) => $.run(AppNavigation.NewProvider.push().pipe(Command.asNoop)),
    RequestedEdit: ($) => {
      const provider = selectedOf(inDrawnOrder(providersOf($.queries.providers)), $.model.selectedId)
      return provider === undefined
        ? $.model
        : $.run(AppNavigation.EditProvider.push({ params: { id: provider.id } }).pipe(Command.asNoop))
    },
    // Asks first, in the footer: y removes, n keeps.
    RequestedRemove: ($) => {
      const provider = selectedOf(inDrawnOrder(providersOf($.queries.providers)), $.model.selectedId)
      return provider === undefined ? $.model : $.evolve({ removing: provider.id, problem: null })
    },
    ConfirmedRemove: ($) =>
      $.model.removing === null
        ? $.model
        : $.evolve({ removing: null }).run(RemoveProvider.make({ id: $.model.removing })),
    CancelledRemove: ($) => $.evolve({ removing: null }),
    // The selection moves to the first row on its own: its id is gone.
    SucceededRemoveProvider: ($) => $.model,
    FailedRemoveProvider: ($, { message }) => $.evolve({ problem: message })
  },
  subscriptions: ({ model, props }) =>
    props.active ? [OpenTuiSubscription.shortcuts(model.removing === null ? keys : confirmKeys)] : [],
  head: () => [Head.title("hearsay")],
  view: (h, model) => {
    const providers = providersOf(h.queries.providers)
    const summaries = new Map(providers.map((provider): [string, ProviderSummary] => [
      provider.id,
      summarize(
        provider,
        h.queries.reported.find(({ args }) => args.page.statusUrl === provider.statusUrl)?.result,
        h.queries.observed.find(({ args }) => args.url === provider.probeUrl)?.result
      )
    ]))
    const selected = selectedOf(inDrawnOrder(providers), model.selectedId)
    const reports = h.queries.reported.map(({ result }) =>
      AsyncResult.isSuccess(result) ? latestReport(result.value) : undefined
    )
    const silent = [...summaries.values()].filter((summary) => summary.silent)

    const cell = (width: number, ...children: ReadonlyArray<View.Input<DashboardScreenMessage>>) =>
      h.text.style({ width, flexShrink: 0, wrapMode: "none", truncate: true }).children(...children)

    const row = (summary: ProviderSummary) => {
      const isSelected = summary.provider.id === selected?.id
      return h.box.key(summary.provider.id)
        .style({ flexDirection: "row", flexShrink: 0, backgroundColor: isSelected ? color.selectedBg : undefined })
        .children(
          cell(widths.marker, isSelected ? h.b("›") : " "),
          cell(widths.dot, h.span.style({ fg: toneColor(summary.claim.tone) }).children("●")),
          h.text.style({ width: widths.name, flexShrink: 0, paddingRight: 1, wrapMode: "none", truncate: true })
            .children(h.b(summary.provider.name)),
          h.text.style({
            flexGrow: 1,
            flexShrink: 1,
            minWidth: 0,
            paddingRight: 1,
            wrapMode: "none",
            truncate: true,
            fg: summary.claim.failed ? color.red : summary.claim.tone === "loading" ? color.muted : color.text
          }).children(
            summary.claim.text,
            summary.incidents !== undefined && summary.incidents !== "No incidents"
              ? h.span.style({ fg: color.muted }).children(` · ${summary.incidents}`)
              : ""
          ),
          cell(
            widths.spark,
            ...(summary.probes === undefined
              ? [h.span.style({ fg: color.muted }).children("no probe")]
              : sparkline(summary.probes.latencies).map(({ char, failed }) =>
                h.span.style({ fg: failed ? color.red : color.text }).children(char)
              ))
          ),
          h.text.style({ width: widths.uptime, flexShrink: 0, textAlign: "right", wrapMode: "none" }).children(
            summary.probes === undefined ? "" : uptimeLabel(summary.probes.uptime)
          ),
          cell(widths.badge, summary.silent ? h.span.style({ fg: color.yellow }).children(" silent") : "")
        )
    }

    const strip = looksLikeItsMe(reports)
      ? h.text.style({ fg: color.red }).children(h.b("It's probably you."), " No status page could be reached.")
      : silent.length > 0
      ? h.text.style({ fg: color.yellow }).children(
        h.b("Silent outage: "),
        silent.map(({ provider }) => provider.name).join(", "),
        " say all is well, but our probes fail."
      )
      : h.text(" ")

    const removing = providers.find((provider) => provider.id === model.removing)
    const footer = removing === undefined
      ? h.text.style({ fg: color.muted, wrapMode: "none", truncate: true }).children(
        h.b("↑↓"), " move  ", h.b("Enter"), " open  ", h.b("r"), " retry  ",
        h.b("n"), " new  ", h.b("e"), " edit  ", h.b("d"), " remove  ", h.b("q"), " quit"
      )
      : h.text.style({ fg: color.yellow }).children(
        h.b(`Remove ${removing.name}?`), " It stops being polled.  ", h.b("y"), " remove  ", h.b("n"), " keep"
      )

    const body = AsyncResult.match(h.queries.providers, {
      onInitial: () => [h.text.style({ fg: color.muted }).children("Loading providers…")],
      onFailure: () => [
        h.text.style({ fg: color.red }).children("The provider list couldn't be loaded."),
        h.text(h.b("a"), " start over with the defaults")
      ],
      onSuccess: ({ value }) =>
        value.length === 0
          ? [
            h.text(h.b("Nothing to compare yet.")),
            h.text("hearsay puts what a status page claims next to what your own probes see."),
            h.text(h.b("a"), " add GitHub, npm, Vercel and others"),
            h.text(h.b("n"), " add your own")
          ]
          : [
            strip,
            h.box.style({ flexDirection: "row" }).children(
              h.text.style({ width: widths.marker + widths.dot + widths.name, flexShrink: 0, fg: color.muted })
                .children("PROVIDER"),
              h.text.style({ flexGrow: 1, fg: color.muted }).children("THEY SAY"),
              h.text.style({ width: widths.spark + widths.uptime, flexShrink: 0, fg: color.muted }).children("WE SEE"),
              h.text.style({ width: widths.badge, flexShrink: 0 }).children("")
            ),
            // Taller than the terminal, the list scrolls; the header stays.
            h.scrollbox.ref(List).style({ flexGrow: 1, focusable: false }).children(...groupsOf(value).map(([group, members]) =>
              h.box.key(group).style({ flexDirection: "column", marginTop: 1, flexShrink: 0 }).children(
                group !== "" && h.text.style({ fg: color.muted, wrapMode: "none", truncate: true }).children(
                  h.b(group.toUpperCase()),
                  `  ${count(members.length, "provider")}`
                ),
                ...members.flatMap((provider) => {
                  const summary = summaries.get(provider.id)
                  return summary === undefined ? [] : [row(summary)]
                })
              )
            ))
          ]
    })

    return h.box.style({ flexDirection: "column", padding: 1, flexGrow: 1 }).children(
      h.text(h.b("hearsay"), h.span.style({ fg: color.muted }).children("  Is it me, or is it them?")),
      h.box.style({ flexDirection: "column", flexGrow: 1, marginTop: 1 }).children(...body),
      model.problem !== null && h.text.style({ fg: color.red }).children(model.problem),
      footer
    )
  }
})
