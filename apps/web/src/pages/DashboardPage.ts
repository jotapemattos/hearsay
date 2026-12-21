import { ProviderDialog } from "#components/ProviderDialog"
import { ProviderRow, RowSkeleton } from "#components/ProviderRow"
import { Exhibit } from "#components/Exhibit"
import { Eyebrow } from "#components/Eyebrow"
import { HeroField } from "#components/HeroField"
import { FolderIcon } from "#components/Sidebar"
import { type Provider, ProvidersTag, type ProviderStoreError, statusPageOf } from "@hearsay/core/domain/Provider"
import { latestReport, looksLikeItsMe } from "@hearsay/core/domain/Signals"
import { summarize, type Verdict, verdictOf } from "@hearsay/core/summary"
import { headline } from "@hearsay/core/testimony"
import { integerOrMissing } from "@hearsay/core/format"
import { ListProviders } from "@hearsay/core/queries/ListProviders"
import { WatchProbes } from "@hearsay/core/queries/WatchProbes"
import { WatchReported } from "@hearsay/core/queries/WatchReported"
import { Array, Cause, Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { defaultProviders, ProviderStore } from "@hearsay/core/providers/services/ProviderStore"
import { Placement } from "../placement.ts"

export const DashboardPageMessage = UiSchema.TaggedEnum({
  ClickedAddDefaultProviders: {},
  SucceededAddDefaultProviders: {},
  FailedAddDefaultProviders: { message: Schema.String },
  SavedProvider: {},
  FailedRow: { id: Schema.String },
  PickedFilter: { filter: Schema.Literals(["all", "issues"]) },
  PickedFolder: { group: Schema.NullOr(Schema.String) }
})

// Fills an empty list with the default providers. `invalidates` refetches
// every query tagged `ProvidersTag`, so the list appears when the run ends.
export class AddDefaultProviders extends Command.Service<AddDefaultProviders>()(
  "providers/AddDefaultProviders",
  { success: DashboardPageMessage, invalidates: () => [ProvidersTag] }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const store = yield* ProviderStore
      return () =>
        Effect.flatMap(defaultProviders, store.replaceAll).pipe(
          Effect.match({
            onSuccess: () => DashboardPageMessage.SucceededAddDefaultProviders(),
            onFailure: (error) => DashboardPageMessage.FailedAddDefaultProviders({ message: error.message })
          })
        )
    })
  )
}

const providersOf = (result: AsyncResult.AsyncResult<ReadonlyArray<Provider>, ProviderStoreError>) =>
  AsyncResult.isSuccess(result) ? result.value : []

export const DashboardPage = Html.component({
  name: "DashboardPage",
  // Where the provider folders live: chips above the board, a menu in the
  // top bar (nothing here), or the board itself split by folder.
  props: Schema.Struct({ placement: Placement }),
  model: Schema.Struct({
    problem: Schema.NullOr(Schema.String),
    // Which rows the board shows: every provider, or only those with a
    // problem.
    filter: Schema.Literals(["all", "issues"]),
    // The folder the chips narrow the board to, or null for every folder.
    group: Schema.NullOr(Schema.String)
  }),
  message: DashboardPageMessage,
  queries: {
    providers: { query: ListProviders, args: () => ({}) },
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
  init: () => ({ problem: null, filter: "all" as const, group: null }),
  update: {
    ClickedAddDefaultProviders: ($) => $.evolve({ problem: null }).run(AddDefaultProviders.make({})),
    SucceededAddDefaultProviders: ($) => $.model,
    FailedAddDefaultProviders: ($, { message }) => $.evolve({ problem: message }),
    // The list refetches by itself: `SaveProvider` invalidates it.
    SavedProvider: ($) => $.model,
    // A row whose own code fails shows its fallback; nothing else changes.
    FailedRow: ($) => $.model,
    PickedFilter: ($, { filter }) => $.evolve({ filter }),
    // Picking the open folder again goes back to every folder.
    PickedFolder: ($, { group }) => $.evolve({ group: group === $.model.group ? null : group })
  },
  view: (h, model) => {
    const providers = providersOf(h.queries.providers)
    const groups = Array.dedupe(providers.map((provider) => provider.group))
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
    const { placement } = h.props
    // A folder picked from the chips that has since gone counts as none.
    const folder = placement === "chips" && model.group !== null && groups.includes(model.group) ? model.group : null
    // The board shows everyone else, all of them or only the troubled, and
    // with the chips, only the picked folder.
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

    const addProvider = ProviderDialog(h, {
      key: "add-provider",
      props: { provider: null, groups },
      onEmit: { Saved: () => DashboardPageMessage.SavedProvider() }
    })

    return AsyncResult.match(h.queries.providers, {
      onInitial: () =>
        h.section.class("band", "board").children(
          h.ul.class("board__rows").children(RowSkeleton(h), RowSkeleton(h), RowSkeleton(h))
        ),
      // Most likely the saved list no longer decodes. Starting over writes
      // the defaults without reading it.
      onFailure: ({ cause }) =>
        h.section.class("band", "empty").children(
          h.h2("The provider list couldn't be loaded"),
          h.p.attr("role", "alert").children(
            Cause.findErrorOption(cause).pipe(
              Option.match({ onNone: () => "Something went wrong.", onSome: (error) => error.message })
            )
          ),
          h.button.class("button")
            .disabled(h.isRunning(AddDefaultProviders))
            .on("click", DashboardPageMessage.ClickedAddDefaultProviders())
            .children("Start over with the defaults"),
          model.problem !== null && h.p.class("form__problem").attr("role", "alert").children(model.problem)
        ),
      onSuccess: ({ value: providers }) =>
        providers.length === 0
          ? h.section.class("band", "empty").children(
            Eyebrow(h, 1, "Getting started"),
            h.h2("Nothing to compare yet"),
            h.p(
              "hearsay puts what a status page claims next to what your own probes see. ",
              "Add the services you depend on to get started."
            ),
            h.div.class("empty__actions").children(
              h.button.class("button")
                .disabled(h.isRunning(AddDefaultProviders))
                .on("click", DashboardPageMessage.ClickedAddDefaultProviders())
                .children("Add GitHub, npm, Vercel and others"),
              addProvider
            ),
            model.problem !== null && h.p.class("form__problem").attr("role", "alert").children(model.problem)
          )
          : h.div.class("dashboard").children(
            h.section.class("band", "hero").children(
              HeroField(h),
              h.div.class("hero__text").children(
                Eyebrow(h, 1, "The verdict"),
                h.h1.class("hero__title").children("Is it ", h.span.class(itsMe && "hero__me").children("me"), ", or", h.br, "is it ", h.span.class("hero__them").children("them?")),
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
            h.section.class("band", "board").attr("aria-labelledby", h.id("board")).children(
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
              // The "Folder chips" placement: one chip per folder, with a dot
              // per provider inside, that narrows the board to it.
              placement === "chips" && groups.length > 1 &&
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
              h.div.class("board__row", "board__columns").attr("aria-hidden", "true").children(
                h.span("Provider"),
                h.span("They say"),
                h.span("We see · last 20"),
                h.span.class("board__num").children("p50"),
                h.span.class("board__num").children("Uptime"),
                h.span("Group")
              ),
              rows.length === 0
                ? h.p.class("board__empty").children("Nobody else has a problem right now.")
                : h.ul.class("board__rows").children(
                  // Each row is its own component watching its own entries,
                  // keyed by provider id: a slow or failing row never holds
                  // up the others. Every child is also a failure boundary.
                  // The "Grouped board" placement heads each folder's rows
                  // with the folder.
                  placement === "grouped"
                    ? groups.flatMap((group) => {
                      const inGroup = rows.filter((provider) => provider.group === group)
                      if (inGroup.length === 0) return []
                      const verdicts = verdictsIn(group)
                      return Array.prepend(
                        inGroup.map(row),
                        h.li.key(`folder:${group}`).class("board__folder").children(
                          h.h3.class("board__folder-name").children(
                            FolderIcon(h, true),
                            group,
                            h.span.class("visually-hidden").children(`, ${folderSummary(verdicts)}`)
                          ),
                          folderDots(verdicts)
                        )
                      )
                    })
                    : rows.map(row)
                )
            )
          )
    })
  }
})
