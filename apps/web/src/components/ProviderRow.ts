import { isSilentOutage, latencies, latestProbe, latestReport, uptime } from "@hearsay/core/domain/Signals"
import type { ObservedStatus } from "@hearsay/core/domain/Observation"
import { Provider, StatusPage, statusPageOf } from "@hearsay/core/domain/Provider"
import type { ReportedStatus } from "@hearsay/core/domain/ReportedStatus"
import { WatchProbes } from "@hearsay/core/queries/WatchProbes"
import { WatchReported } from "@hearsay/core/queries/WatchReported"
import { Effect, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema, type View } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppRoute } from "../routes.ts"
import { count, fetchErrorLabel, host, indicatorTone, latencyLabel, missing, uptimeLabel } from "@hearsay/core/format"
import { Sparkline } from "./Sparkline.ts"

export const ProviderRowMessage = UiSchema.TaggedEnum({
  ClickedRetry: {}
})
export type ProviderRowMessage = typeof ProviderRowMessage.Type

// Reads a provider's status page again now. The body does nothing:
// `invalidates` restarts the provider's watch stream when the run ends, and
// the stream reads at once. Its history lives in `Timelines`, so the restart
// keeps it. Without `success` the Command is silent.
export class RetryReportedStatus extends Command.Service<RetryReportedStatus>()(
  "status/RetryReportedStatus",
  {
    args: { page: StatusPage },
    invalidates: ({ page }) => [WatchReported.entry({ page })]
  }
) {
  static readonly layer = this.toLayer(Effect.succeed(() => Effect.void))
}

const incidentsLabel = (status: ReportedStatus): string =>
  status.incidents.length === 0 ? "No incidents" : count(status.incidents.length, "incident")

const skeleton = <M>(h: Html.H<M>, width: string) => h.span.class("skeleton").style({ width })

// The probe query is disabled, so `Initial` and not waiting, for a provider
// without a probe URL.
const probeArgs = (provider: Provider) =>
  provider.probeUrl === undefined ? undefined : { url: provider.probeUrl }

// One provider's row. It owns no state: what it shows is derived from its two
// timelines, which the runtime keeps beside the (empty) Model.
export const ProviderRow = Html.component({
  name: "ProviderRow",
  props: Schema.Struct({ provider: Provider }),
  model: Schema.Null,
  message: ProviderRowMessage,
  queries: {
    reported: { query: WatchReported, args: ({ props }) => ({ page: statusPageOf(props.provider) }) },
    observed: { query: WatchProbes, args: ({ props }) => probeArgs(props.provider) }
  }
}).make({
  init: () => null,
  update: {
    ClickedRetry: ($) => $.run(RetryReportedStatus.make({ page: statusPageOf($.props.provider) }))
  },
  view: (h) => {
    const { provider } = h.props
    const reported = h.queries.reported
    const observed = h.queries.observed
    const report = AsyncResult.isSuccess(reported) ? latestReport(reported.value) : undefined
    const silent = AsyncResult.isSuccess(reported) && AsyncResult.isSuccess(observed) &&
      isSilentOutage(reported.value, observed.value)

    // They say: the latest read of the status page.
    const claim: {
      readonly tone: string
      readonly text: View.Input<ProviderRowMessage>
      readonly alert: boolean
    } = AsyncResult.isFailure(reported)
      ? { tone: "error", text: "Something went wrong", alert: true }
      : report === undefined
      ? { tone: "loading", text: skeleton(h, "60%"), alert: false }
      : report._tag === "ReportFailed"
      ? {
        tone: "error",
        text: h.span.attr("title", report.error.url).children(fetchErrorLabel(report.error, "status page")),
        alert: true
      }
      : {
        tone: indicatorTone(report.status.indicator),
        text: h.span.attr("title", report.status.description).children(report.status.description),
        alert: false
      }

    // We see: latency over the last probes and the share that succeeded.
    const evidence: View.Input<ProviderRowMessage> = probeArgs(provider) === undefined
      ? h.span.class("muted").children("No probe")
      : AsyncResult.isSuccess(observed) && observed.value.probes.length > 0
      ? h.span.class("evidence").attr("title", probeTitle(observed.value)).children(
        Sparkline(h, latencies(observed.value)),
        h.span.class("evidence__uptime").children(uptimeLabel(uptime(observed.value)))
      )
      : AsyncResult.isFailure(observed)
      ? missing
      : skeleton(h, "70%")

    const last: View.Input<ProviderRowMessage> = report?._tag === "ReportFailed"
      // Named after the provider: a list of buttons all called "Retry" is
      // ambiguous when read out of context by a screen reader.
      ? h.button.class("retry").attr("aria-label", `Retry ${provider.name}`)
        .disabled(reported.waiting || h.isRunning(RetryReportedStatus))
        .on("click", ProviderRowMessage.ClickedRetry())
        .children("Retry")
      : report === undefined
      ? skeleton(h, "80%")
      : incidentsLabel(report.status)

    return h.li.class("row", silent && "row--silent").attr("aria-busy", report === undefined ? "true" : "false")
      .children(
        h.span.class("row__name").children(
          h.a.attr("href", AppRoute.Provider.href({ params: { id: provider.id } })).attr("title", provider.name)
            .children(provider.name),
          h.small.attr("title", provider.statusUrl).children(host(provider.statusUrl))
        ),
        h.span.class("row__dot", `tone-${claim.tone}`).attr("aria-hidden", "true"),
        h.span.class("row__status", claim.alert && "row__status--error")
          .attr("role", claim.alert ? "alert" : "status")
          .children(claim.text),
        h.span.class("row__cell").children(
          evidence,
          silent && h.span.class("badge badge--silent").attr("title", "Silent outage: their page says all is well, our probes fail").children("Silent")
        ),
        h.span.class("row__cell", "row__cell--last").children(last)
      )
  }
})

const probeTitle = (observed: ObservedStatus): string => {
  const probe = latestProbe(observed)
  return probe === undefined
    ? missing
    : probe._tag === "ProbeOk"
    ? `Last probe: ${latencyLabel(probe.latencyMillis)}`
    : `Last probe: ${fetchErrorLabel(probe.error, "probe")}`
}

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
