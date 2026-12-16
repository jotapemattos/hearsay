import { ProviderDialog } from "#components/ProviderDialog"
import { ProviderRow, RowSkeleton } from "#components/ProviderRow"
import { SignalStrip } from "#components/SignalStrip"
import { count } from "@hearsay/core/format"
import { type Provider, ProvidersTag, type ProviderStoreError, statusPageOf } from "@hearsay/core/domain/Provider"
import { isSilentOutage, latestReport, looksLikeItsMe } from "@hearsay/core/domain/Signals"
import { ListProviders } from "@hearsay/core/queries/ListProviders"
import { WatchProbes } from "@hearsay/core/queries/WatchProbes"
import { WatchReported } from "@hearsay/core/queries/WatchReported"
import { Array, Cause, Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { defaultProviders, ProviderStore } from "@hearsay/core/providers/services/ProviderStore"

export const DashboardPageMessage = UiSchema.TaggedEnum({
  ClickedAddDefaultProviders: {},
  SucceededAddDefaultProviders: {},
  FailedAddDefaultProviders: { message: Schema.String },
  SavedProvider: {},
  FailedRow: { id: Schema.String }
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

const groupsOf = (providers: ReadonlyArray<Provider>) =>
  Object.entries(Array.groupBy(providers, (provider) => provider.group))

const providersOf = (result: AsyncResult.AsyncResult<ReadonlyArray<Provider>, ProviderStoreError>) =>
  AsyncResult.isSuccess(result) ? result.value : []

export const DashboardPage = Html.component({
  name: "DashboardPage",
  model: Schema.Struct({ problem: Schema.NullOr(Schema.String) }),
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
  init: () => ({ problem: null }),
  update: {
    ClickedAddDefaultProviders: ($) => $.evolve({ problem: null }).run(AddDefaultProviders.make({})),
    SucceededAddDefaultProviders: ($) => $.model,
    FailedAddDefaultProviders: ($, { message }) => $.evolve({ problem: message }),
    // The list refetches by itself: `SaveProvider` invalidates it.
    SavedProvider: ($) => $.model,
    // A row whose own code fails shows its fallback; nothing else changes.
    FailedRow: ($) => $.model
  },
  view: (h, model) => {
    const providers = providersOf(h.queries.providers)
    const groups = Array.dedupe(providers.map((provider) => provider.group))
    const reportOf = (provider: Provider) => {
      const result = h.queries.reported.find(({ args }) => args.page.statusUrl === provider.statusUrl)?.result
      return result !== undefined && AsyncResult.isSuccess(result) ? result.value : undefined
    }
    const observedOf = (provider: Provider) => {
      const result = h.queries.observed.find(({ args }) => args.url === provider.probeUrl)?.result
      return result !== undefined && AsyncResult.isSuccess(result) ? result.value : undefined
    }
    const reports = providers.map((provider) => {
      const reported = reportOf(provider)
      return reported === undefined ? undefined : latestReport(reported)
    })
    const silent = providers.filter((provider) => {
      const reported = reportOf(provider)
      const observed = observedOf(provider)
      return reported !== undefined && observed !== undefined && isSilentOutage(reported, observed)
    })

    const addProvider = ProviderDialog(h, {
      key: "add-provider",
      props: { provider: null, groups },
      onEmit: { Saved: () => DashboardPageMessage.SavedProvider() }
    })

    return AsyncResult.match(h.queries.providers, {
      onInitial: () =>
        h.section.class("group").children(
          h.h2.class("group__header").children(h.span.class("skeleton").style({ width: "8rem" })),
          h.ul.class("rows").children(RowSkeleton(h), RowSkeleton(h), RowSkeleton(h))
        ),
      // Most likely the saved list no longer decodes. Starting over writes
      // the defaults without reading it.
      onFailure: ({ cause }) =>
        h.section.class("empty").children(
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
          ? h.section.class("empty").children(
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
          : h.div(
            h.div.class("toolbar").children(addProvider),
            SignalStrip(h, { itsMe: looksLikeItsMe(reports), silent }),
            h.div.class("columns").attr("aria-hidden", "true").children(
              h.span("Provider"),
              h.span(),
              h.span("They say"),
              h.span("We see"),
              h.span()
            ),
            groupsOf(providers).map(([group, members]) =>
              h.section.key(group).class("group").children(
                h.h2.class("group__header").children(
                  h.span.class("group__name").attr("title", group).children(group),
                  h.span.class("group__count").children(count(members.length, "provider"))
                ),
                h.ul.class("rows").children(
                  // Each row is its own component watching its own entries,
                  // keyed by provider id: a slow or failing row never holds
                  // up the others. Every child is also a failure boundary.
                  members.map((provider) =>
                    ProviderRow(h, {
                      key: provider.id,
                      props: { provider },
                      onFailure: () => DashboardPageMessage.FailedRow({ id: provider.id }),
                      fallback: () =>
                        h.li.class("row").children(
                          h.span.class("row__name").children(h.strong(provider.name)),
                          h.span.class("row__dot", "tone-error"),
                          h.span.class("row__status", "row__status--error").children("This row crashed")
                        )
                    })
                  )
                )
              )
            )
          )
    })
  }
})
