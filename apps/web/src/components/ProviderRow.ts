import type { FetchError } from "#domain/FetchError"
import { Provider } from "#domain/Provider"
import type { ReportedStatus } from "#domain/ReportedStatus"
import { GetReportedStatus } from "#queries/GetReportedStatus"
import { Effect, Match, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, UiSchema, type View } from "effect/ui"
import { Html } from "effect/ui/html"
import { count, host, indicatorTone, integerOrMissing, isAffected, missing } from "./format.ts"

export const ProviderRowMessage = UiSchema.TaggedEnum({
  ClickedRetry: {}
})
export type ProviderRowMessage = typeof ProviderRowMessage.Type

// Asks for a provider's status again. The body does nothing: `invalidates`
// marks the provider's query entry stale when the run ends, and since this
// row watches that entry, it refetches at once. Without `success` the
// Command is silent, so no result message is needed.
export class RetryReportedStatus extends Command.Service<RetryReportedStatus>()(
  "status/RetryReportedStatus",
  {
    args: { provider: Provider },
    invalidates: ({ provider }) => [GetReportedStatus.entry({ provider })]
  }
) {
  static readonly layer = this.toLayer(Effect.succeed(() => Effect.void))
}

// What a failed fetch says in the row, one line per tag.
const errorLabel = (error: FetchError): string =>
  Match.valueTags(error, {
    Timeout: ({ afterMillis }) => `Timed out after ${afterMillis / 1000}s`,
    HttpError: ({ status }) => `Status page answered ${status}`,
    NetworkError: () => "Couldn't reach the status page",
    DecodeError: () => "Status page sent something unexpected"
  })

const componentsLabel = (status: ReportedStatus): string => {
  const affected = status.components.filter((component) => isAffected(component.status)).length
  return affected === 0
    ? count(status.components.length, "component")
    : `${integerOrMissing(affected)} of ${integerOrMissing(status.components.length)} affected`
}

const incidentsLabel = (status: ReportedStatus): string =>
  status.incidents.length === 0 ? "No incidents" : count(status.incidents.length, "incident")

export const ProviderRowNoDeps = Html.component({
  name: "ProviderRow",
  props: Schema.Struct({ provider: Provider }),
  // The row owns no state: what it shows is the `reported` query's result,
  // which the runtime keeps beside the Model and re-renders on change.
  model: Schema.Null,
  message: ProviderRowMessage,
  queries: {
    reported: { query: GetReportedStatus, args: ({ props }) => ({ provider: props.provider }) }
  }
}).make({
  init: () => null,
  update: {
    ClickedRetry: ($) => $.run(RetryReportedStatus.make({ provider: $.props.provider }))
  },
  view: (h) => {
    const { provider } = h.props
    // Every state draws the same five cells, so the row never changes size
    // when its data arrives or fails.
    const row = (cells: {
      readonly tone: string
      readonly status: View.Input<ProviderRowMessage>
      readonly components: View.Input<ProviderRowMessage>
      readonly last: View.Input<ProviderRowMessage>
      readonly alert?: boolean
    }) =>
      h.li.class("row").attr("aria-busy", cells.tone === "loading" ? "true" : "false").children(
        h.span.class("row__name").children(
          h.strong.attr("title", provider.name).children(provider.name),
          h.small.attr("title", provider.statusUrl).children(host(provider.statusUrl))
        ),
        h.span.class("row__dot", `tone-${cells.tone}`).attr("aria-hidden", "true"),
        h.span.class("row__status", cells.alert === true && "row__status--error")
          .attr("role", cells.alert === true ? "alert" : "status")
          .children(cells.status),
        h.span.class("row__cell").children(cells.components),
        h.span.class("row__cell", "row__cell--last").children(cells.last)
      )

    const skeleton = (width: string) => h.span.class("skeleton").style({ width })

    return AsyncResult.matchWithError(h.queries.reported, {
      onInitial: () =>
        row({ tone: "loading", status: skeleton("60%"), components: skeleton("70%"), last: skeleton("80%") }),
      onError: (error, { waiting }) =>
        row({
          tone: "error",
          alert: true,
          status: h.span.attr("title", error.url).children(errorLabel(error)),
          components: missing,
          last: h.button.class("retry").disabled(waiting)
            .on("click", ProviderRowMessage.ClickedRetry())
            .children(waiting ? "Retrying…" : "Retry")
        }),
      onDefect: () =>
        row({ tone: "error", alert: true, status: "Something went wrong", components: missing, last: missing }),
      onSuccess: ({ value }) =>
        row({
          tone: indicatorTone(value.indicator),
          status: h.span.attr("title", value.description).children(value.description),
          components: componentsLabel(value),
          last: incidentsLabel(value)
        })
    })
  }
})

// The row provides its own Commands and queries. Their `StatusSource` comes
// from above: the dashboard decides whether status is live or a fixture.
export const ProviderRow = ProviderRowNoDeps.pipe(
  Component.provide([GetReportedStatus.layer, RetryReportedStatus.layer])
)

// A row before its provider is known, sized like a real one: the same five
// cells, with bars where the text goes.
export const RowSkeleton = <M>(h: Html.H<M>) =>
  h.li.class("row").attr("aria-hidden", "true").children(
    h.span.class("row__name").children(
      h.span.class("skeleton").style({ width: "50%" }),
      h.span.class("skeleton skeleton--small").style({ width: "70%" })
    ),
    h.span.class("row__dot", "tone-loading"),
    h.span.class("skeleton").style({ width: "60%" }),
    h.span.class("skeleton").style({ width: "70%" }),
    h.span.class("skeleton").style({ width: "80%" })
  )
