import { ProviderRow, RowSkeleton } from "#components/ProviderRow"
import { count } from "#components/format"
import { type Provider, ProvidersTag } from "#domain/Provider"
import { ListProviders } from "#queries/ListProviders"
import { Array, Effect, Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Dataset, datasetLayer } from "../dev/Dataset.ts"
import { defaultProviders, ProviderStore } from "../providers/services/ProviderStore.ts"

export const DashboardPageMessage = UiSchema.TaggedEnum({
  ClickedAddDefaultProviders: {},
  FailedRow: { id: Schema.String }
})

// Fills an empty list with the default providers. `invalidates` refetches
// every query tagged `ProvidersTag`, so the list appears when the run ends.
export class AddDefaultProviders extends Command.Service<AddDefaultProviders>()(
  "providers/AddDefaultProviders",
  { invalidates: () => [ProvidersTag] }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const store = yield* ProviderStore
      return () => Effect.flatMap(defaultProviders, store.replaceAll)
    })
  )
}

const groupsOf = (providers: ReadonlyArray<Provider>) =>
  Object.entries(Array.groupBy(providers, (provider) => provider.group))

export const DashboardPageNoDeps = Html.component({
  name: "DashboardPage",
  // The dataset is read only to pick Layers (see below). The parent re-keys
  // this page when it changes, so a change mounts a fresh page.
  props: Schema.Struct({ dataset: Dataset }),
  model: Schema.Null,
  message: DashboardPageMessage,
  queries: { providers: { query: ListProviders, args: () => ({}) } }
}).make({
  init: () => null,
  update: {
    ClickedAddDefaultProviders: ($) => $.run(AddDefaultProviders.make({})),
    // A row whose own code fails shows its fallback; nothing else changes.
    FailedRow: ($) => $.model
  },
  view: (h) =>
    AsyncResult.match(h.queries.providers, {
      onInitial: () =>
        h.section.class("group").children(
          h.h2.class("group__header").children(h.span.class("skeleton").style({ width: "8rem" })),
          h.ul.class("rows").children(RowSkeleton(h), RowSkeleton(h), RowSkeleton(h))
        ),
      onFailure: () => h.p.attr("role", "alert").children("The provider list couldn't be loaded."),
      onSuccess: ({ value: providers }) =>
        providers.length === 0
          ? h.section.class("empty").children(
            h.h2("Nothing to compare yet"),
            h.p(
              "hearsay puts what a status page claims next to what your own probes see. ",
              "Add the services you depend on to get started."
            ),
            h.button.class("button")
              .disabled(h.isRunning(AddDefaultProviders))
              .on("click", DashboardPageMessage.ClickedAddDefaultProviders())
              .children("Add GitHub, npm, Vercel and others")
          )
          : h.div(
            groupsOf(providers).map(([group, members]) =>
              h.section.key(group).class("group").children(
                h.h2.class("group__header").children(
                  h.span.class("group__name").attr("title", group).children(group),
                  h.span.class("group__count").children(count(members.length, "provider"))
                ),
                h.ul.class("rows").children(
                  // Each row is its own component with its own query, keyed
                  // by provider id: a slow or failing row never holds up the
                  // others. Every child is also a failure boundary, so a
                  // row that crashes shows its fallback and nothing more.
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
})

// The page builds its Layers from props, once per instance: the dataset's
// provider store and status source, then the queries and Commands on top.
// `provideMerge` keeps `StatusSource` visible below, where each row's query
// needs it.
//
// It also gets a query cache of its own. Results are cached by query and
// args, not by Layer, so with the app-wide cache a fresh page would still
// be served the previous dataset's provider list.
export const DashboardPage = DashboardPageNoDeps.pipe(
  Component.provide((props: { readonly dataset: Dataset }) =>
    Layer.mergeAll(ListProviders.layer, AddDefaultProviders.layer).pipe(
      Layer.provideMerge(Layer.merge(datasetLayer(props.dataset), Query.layer()))
    )
  )
)
