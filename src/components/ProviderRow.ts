import type { FetchError } from "#domain/FetchError"
import { Provider } from "#domain/Provider"
import type { ReportedStatus } from "#domain/ReportedStatus"
import { GetReportedStatus } from "#queries/GetReportedStatus"
import { Layer, Match, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Component } from "effect/ui"
import { Html } from "effect/ui/html"
import * as StatuspageSource from "../status/services/StatuspageSource.ts"
import { count, host, indicatorTone, isAffected, missing } from "./format.ts"

type H = Html.H<never>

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
    : `${affected} of ${count(status.components.length, "component")} affected`
}

const Cells = (h: H, cells: {
  readonly tone: string
  readonly status: string
  readonly components: string
  readonly incidents: string
}) => [
  h.span.class("row__dot", `tone-${cells.tone}`).attr("aria-hidden", "true"),
  h.span.class("row__status").children(cells.status),
  h.span.class("row__cell").children(cells.components),
  h.span.class("row__cell").children(cells.incidents)
]

// One provider's row. It owns no state yet: everything it shows is the
// `reported` query's result, which the runtime keeps beside the (empty)
// Model and re-renders on change. No message is involved.
export const ProviderRowNoDeps = Html.component({
  name: "ProviderRow",
  props: Schema.Struct({ provider: Provider }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    reported: { query: GetReportedStatus, args: ({ props }) => ({ provider: props.provider }) }
  }
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h, _model) =>
    h.li.class("row").children(
      h.span.class("row__name").children(
        h.strong(h.props.provider.name),
        h.small(host(h.props.provider.statusUrl))
      ),
      ...AsyncResult.matchWithError(h.queries.reported, {
        onInitial: () =>
          Cells(h, { tone: "loading", status: "Loading…", components: missing, incidents: missing }),
        onError: (error) =>
          Cells(h, { tone: "error", status: errorLabel(error), components: missing, incidents: missing }),
        onDefect: () =>
          Cells(h, { tone: "error", status: "Something went wrong", components: missing, incidents: missing }),
        onSuccess: ({ value }) =>
          Cells(h, {
            tone: indicatorTone(value.indicator),
            status: value.description,
            components: componentsLabel(value),
            incidents: value.incidents.length === 0 ? "No incidents" : count(value.incidents.length, "incident")
          })
      })
    )
})

// The row with its domain Layers provided: the query, and the Statuspage
// implementation of the StatusSource it captures. `HttpClient` is left for
// the entry module, since it's a platform Layer.
export const ProviderRow = ProviderRowNoDeps.pipe(
  Component.provide(GetReportedStatus.layer.pipe(Layer.provide(StatuspageSource.layer)))
)
