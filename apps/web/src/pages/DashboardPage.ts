import { ProviderDialog } from "#components/ProviderDialog"
import { ProviderRow, RowSkeleton } from "#components/ProviderRow"
import { Exhibit } from "#components/Exhibit"
import { Eyebrow } from "#components/Eyebrow"
import { FirstRun, FirstRunTitle } from "#components/FirstRun"
import { StarterPicker } from "#components/StarterPicker"
import { ProviderBackup } from "#components/ProviderBackup"
import { HeroField } from "#components/HeroField"
import { ProbeLegend } from "#components/ProbeLegend"
import { FolderIcon } from "#components/FolderIcon"
import { groupsOf, type Provider, ProvidersTag, type ProviderStoreError, statusPageOf } from "@hearsay/core/domain/Provider"
import { latestReport, looksLikeItsMe } from "@hearsay/core/domain/Signals"
import { summarize, type Verdict, verdictOf } from "@hearsay/core/summary"
import { headline } from "@hearsay/core/testimony"
import { integerOrMissing } from "@hearsay/core/format"
import { ListProviders } from "@hearsay/core/queries/ListProviders"
import { WatchProbes } from "@hearsay/core/queries/WatchProbes"
import { WatchReported } from "@hearsay/core/queries/WatchReported"
import { Cause, Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { ProviderStore } from "@hearsay/core/providers/services/ProviderStore"

export const DashboardPageMessage = UiSchema.TaggedEnum({
  ClickedStartOver: {},
  SucceededStartOver: {},
  FailedStartOver: { message: Schema.String },
  SavedProvider: {},
  ChangedProviders: { empty: Schema.Boolean },
  FocusedVerdict: {},
  FocusedFirstRun: {},
  FailedRow: { id: Schema.String },
  PickedFilter: { filter: Schema.Literals(["all", "issues"]) },
  PickedFolder: { group: Schema.NullOr(Schema.String) }
})

// Replaces a list that can't be read with an empty one. The store sets the
// unreadable one aside first. `invalidates` refetches every query tagged
// `ProvidersTag`, so the first-run page appears when the run ends.
export class StartOver extends Command.Service<StartOver>()(
  "providers/StartOver",
  { success: DashboardPageMessage, invalidates: () => [ProvidersTag] }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const store = yield* ProviderStore
      return () =>
        store.replaceAll([]).pipe(
          Effect.match({
            onSuccess: () => DashboardPageMessage.SucceededStartOver(),
            onFailure: (error) => DashboardPageMessage.FailedStartOver({ message: error.message })
          })
        )
    })
  )
}

// The verdict's heading, where focus goes when the first providers arrive.
const VerdictTitle = Html.ref("DashboardPage.verdict", "h1")

const providersOf = (result: AsyncResult.AsyncResult<ReadonlyArray<Provider>, ProviderStoreError>) =>
  AsyncResult.isSuccess(result) ? result.value : []

export const DashboardPage = Html.component({
  name: "DashboardPage",
  // Whether there was a list before, so an empty one was just emptied.
  props: Schema.Struct({ hadList: Schema.Boolean }),
  model: Schema.Struct({
    problem: Schema.NullOr(Schema.String),
    // Which rows the board shows: every provider, or only those with a
    // problem.
    filter: Schema.Literals(["all", "issues"]),
    // The folder the chips narrow the board to, or null for every folder.
    group: Schema.NullOr(Schema.String),
    // Whether the list was last seen empty, on the first-run page.
    firstRun: Schema.Boolean
  }),
  message: DashboardPageMessage,
  queries: {
    providers: {
      query: ListProviders,
      args: () => ({}),
      onChange: (result) =>
        AsyncResult.isSuccess(result)
          ? DashboardPageMessage.ChangedProviders({ empty: result.value.length === 0 })
          : undefined
    },
    // The same entries the rows watch: reading them here starts nothing new.
    // They feed the strip above the rows.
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
  init: () => ({ problem: null, filter: "all" as const, group: null, firstRun: false }),
  update: {
    ClickedStartOver: ($) => $.evolve({ problem: null }).run(StartOver.make({})),
    SucceededStartOver: ($) => $.model,
    FailedStartOver: ($, { message }) => $.evolve({ problem: message }),
    // The list refetches by itself: `SaveProvider` invalidates it.
    SavedProvider: ($) => $.model,
    // Adding or importing from the first-run page takes that page, and the
    // button focus would return to, with it. Emptying the list takes the
    // button that did it too. A first visit leaves focus where it is.
    ChangedProviders: ($, { empty }) =>
      empty
        ? $.props.hadList && !$.model.firstRun
          ? $.evolve({ firstRun: true }).run(
            HtmlCommand.focus(FirstRunTitle, () => DashboardPageMessage.FocusedFirstRun())
          )
          : $.evolve({ firstRun: true })
        : $.model.firstRun
        ? $.evolve({ firstRun: false }).run(HtmlCommand.focus(VerdictTitle, () => DashboardPageMessage.FocusedVerdict()))
        : $.model,
    FocusedVerdict: ($) => $.model,
    FocusedFirstRun: ($) => $.model,
    // A row whose own code fails shows its fallback; nothing else changes.
    FailedRow: ($) => $.model,
    PickedFilter: ($, { filter }) => $.evolve({ filter }),
    // Picking the open folder again goes back to every folder.
    PickedFolder: ($, { group }) => $.evolve({ group: group === $.model.group ? null : group })
  },
  view: (h, model) => {
    const providers = providersOf(h.queries.providers)
    const groups = groupsOf(providers)
    const reportedOf = (provider: Provider) =>
      h.queries.reported.find(({ args }) => args.page.statusUrl === provider.statusUrl)?.result
    const observedOf = (provider: Provider) =>
      h.queries.observed.find(({ args }) => args.url === provider.probeUrl)?.result
    const valueOf = <A>(result: AsyncResult.AsyncResult<A, unknown> | undefined) =>
      result !== undefined && AsyncResult.isSuccess(result) ? result.value : undefined
    const summaries = providers.map((provider) => summarize(provider, reportedOf(provider), observedOf(provider)))
    const itsMe = looksLikeItsMe(providers.map((provider) => {
      const reported = valueOf(reportedOf(provider))
      return reported === undefined ? undefined : latestReport(reported)
    }))
    const tally = (wanted: ReadonlyArray<string>) =>
      summaries.filter((summary) => wanted.includes(verdictOf(summary))).length

    // Exhibit A: the first silent outage, with its latest claim and probes.
    const exhibit = summaries.flatMap((summary) => {
      if (!summary.silent) return []
      const report = latestReport(valueOf(reportedOf(summary.provider)) ?? { samples: [] })
      const observed = valueOf(observedOf(summary.provider))
      return report?._tag === "Reported" && observed !== undefined
        ? [{ provider: summary.provider, status: report.status, observed }]
        : []
    })[0]
    // A folder picked from the chips that has since gone counts as none.
    const folder = model.group !== null && groups.includes(model.group) ? model.group : null
    // The board shows everyone else, all of them or only the troubled, and
    // only the picked folder if there is one.
    const rows = summaries.filter((summary) =>
      summary.provider.id !== exhibit?.provider.id &&
      (model.filter === "all" || !["operational", "loading"].includes(verdictOf(summary))) &&
      (folder === null || summary.provider.group === folder)
    ).map((summary) => summary.provider)
    const verdictsIn = (group: string): ReadonlyArray<Verdict> =>
      summaries.filter((summary) => summary.provider.group === group).map(verdictOf)
    const folderDots = (verdicts: ReadonlyArray<Verdict>) =>
      h.span.class("folder-dots").attr("aria-hidden", "true").children(
        verdicts.slice(0, 6).map((verdict, index) =>
          h.span.key(`${index}`).class("dot", "dot--small", `verdict-${verdict}`)
        ),
        verdicts.length > 6 && h.span.class("folder-dots__more").children(`+${verdicts.length - 6}`)
      )
    const folderSummary = (verdicts: ReadonlyArray<Verdict>) => {
      const troubled = verdicts.filter((verdict) => !["operational", "loading"].includes(verdict)).length
      const providers = `${verdicts.length} ${verdicts.length === 1 ? "provider" : "providers"}`
      return troubled === 0 ? providers : `${providers}, ${troubled} with ${troubled === 1 ? "a problem" : "problems"}`
    }
    const row = (provider: Provider) =>
      ProviderRow(h, {
        key: provider.id,
        props: { provider },
        onFailure: () => DashboardPageMessage.FailedRow({ id: provider.id }),
        fallback: () =>
          h.li.class("board__row").children(
            h.span.class("board__provider").children(h.strong(provider.name)),
            h.span.class("board__say", "row__status--error").children("This row crashed")
          )
      })

    return AsyncResult.match(h.queries.providers, {
      onInitial: () =>
        h.section.class("band", "board").children(
          h.ul.class("board__rows").children(RowSkeleton(h), RowSkeleton(h), RowSkeleton(h))
        ),
      // Most likely the saved list no longer decodes. Starting over writes
      // an empty list without reading it.
      onFailure: ({ cause }) =>
        h.section.class("band", "empty").children(
          h.h2("The provider list couldn't be loaded"),
          h.p.attr("role", "alert").children(
            Cause.findErrorOption(cause).pipe(
              Option.match({ onNone: () => "Something went wrong.", onSome: (error) => error.message })
            )
          ),
          h.button.class("button")
            .disabled(h.isRunning(StartOver))
            .on("click", DashboardPageMessage.ClickedStartOver())
            .children("Start over with an empty list"),
          model.problem !== null && h.p.class("form__problem").attr("role", "alert").children(model.problem)
        ),
      onSuccess: ({ value: providers }) =>
        providers.length === 0
          ? FirstRun(h, {
            starters: StarterPicker(h, {}),
            own: h.div.class("own__actions").children(
              ProviderDialog(h, {
                key: "add-provider",
                props: { provider: null, groups, quiet: true },
                onEmit: { Saved: () => DashboardPageMessage.SavedProvider() }
              }),
              ProviderBackup(h, { key: "first-run-backup", props: { providers, importOnly: true } })
            )
          })
          : h.div.class("dashboard").children(
            h.section.class("band", "hero").children(
              HeroField(h),
              h.div.class("hero__text").children(
                Eyebrow(h, 1, "The verdict"),
                h.h1.class("hero__title").ref(VerdictTitle).attr("tabindex", "-1").children("Is it ", h.span.class(itsMe && "hero__me").children("me"), ", or", h.br, "is it ", h.span.class("hero__them").children("them?")),
                h.p.class("hero__answer").attr("role", "status").children(headline(summaries, itsMe))
              ),
              // The count beside the verdict, one line per kind of answer.
              h.dl.class("scoreboard").children(
                ([
                  ["operational", "operational", ["operational"]],
                  ["degraded", "with issues", ["degraded", "outage", "maintenance", "unreachable"]],
                  ["silent", "silent outage", ["silent"]]
                ] as const).map(([verdict, label, wanted]) => {
                  const value = tally(wanted)
                  return h.div.key(verdict)
                    .class("scoreboard__cell", `verdict-${verdict}`, verdict === "silent" && value > 0 && "scoreboard__cell--lit")
                    .children(
                      h.dt.key("label").children(label),
                      // Keyed by the count, so a new count is a new element
                      // that eases in.
                      h.dd.key(`${value}`).children(integerOrMissing(value))
                    )
                })
              )
            ),
            exhibit !== undefined && Exhibit(h, exhibit.provider, exhibit.status, exhibit.observed),
            h.section.class("band", "board", groups.length === 0 && "board--no-groups").attr("aria-labelledby", h.id("board")).children(
              h.header.class("board__header").children(
                h.div.class("band__heading").children(
                  Eyebrow(h, exhibit === undefined ? 2 : 3, "Everyone"),
                  h.h2.attr("id", h.id("board")).children(exhibit === undefined ? "The room" : "The rest of the room")
                ),
                h.div.class("segmented").attrs({ role: "group", "aria-label": "Show" }).children(
                  ([["all", "All"], ["issues", "Issues only"]] as const).map(([filter, label]) =>
                    h.button.key(filter)
                      .attr("aria-pressed", model.filter === filter ? "true" : "false")
                      .on("click", DashboardPageMessage.PickedFilter({ filter }))
                      .children(label)
                  )
                )
              ),
              // The folders: one chip per folder, with a dot per provider
              // inside, that narrows the board to it.
              groups.length > 0 &&
                h.div.class("folders").attrs({ role: "group", "aria-label": "Folders" }).children(
                  groups.map((group) => {
                    const verdicts = verdictsIn(group)
                    return h.button.key(group)
                      .class("folder-chip", verdicts.includes("silent") && "folder-chip--silent")
                      .attrs({
                        type: "button",
                        "aria-pressed": folder === group ? "true" : "false",
                        "aria-label": `${group}, ${folderSummary(verdicts)}`
                      })
                      .on("click", DashboardPageMessage.PickedFolder({ group }))
                      .children(
                        FolderIcon(h, folder === group),
                        h.span.class("folder-chip__name").attr("title", group).children(group),
                        folderDots(verdicts)
                      )
                  })
                ),
              // The column titles, with the key to the probe bars' colours
              // under theirs. The titles repeat what each row says, so only
              // the key is read out.
              h.div.class("board__row", "board__columns").children(
                h.span.attr("aria-hidden", "true").children("Provider"),
                h.span.attr("aria-hidden", "true").children("They say"),
                h.span.attr("aria-hidden", "true").children("We see · last 20"),
                h.span.class("board__num").attr("aria-hidden", "true").children("p50"),
                h.span.class("board__num").attr("aria-hidden", "true").children("Uptime"),
                h.span.attr("aria-hidden", "true").children("Group"),
                ProbeLegend(h)
              ),
              rows.length === 0
                ? h.p.class("board__empty").children("Nobody else has a problem right now.")
                : h.ul.class("board__rows").children(
                  // Each row is its own component watching its own entries,
                  // keyed by provider id: a slow or failing row never holds
                  // up the others. Every child is also a failure boundary.
                  rows.map(row)
                )
            )
          )
    })
  }
})
