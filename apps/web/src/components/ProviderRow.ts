import { hidesStatus, latestProbe, medianLatency } from "@hearsay/core/domain/Signals"
import type { ObservedStatus } from "@hearsay/core/domain/Observation"
import { RetryReportedStatus } from "@hearsay/core/commands/RetryReportedStatus"
import { Provider, statusPageOf } from "@hearsay/core/domain/Provider"
import { WatchProbes } from "@hearsay/core/queries/WatchProbes"
import { WatchReported } from "@hearsay/core/queries/WatchReported"
import { type ClaimTone, summarize } from "@hearsay/core/summary"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema, type View } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppRoute } from "../routes.ts"
import { fetchErrorLabel, host, latencyLabel, missing, probeAnswerLabel } from "@hearsay/core/format"
import { ProbeBars } from "./ProbeBars.ts"

export const ProviderRowMessage = UiSchema.TaggedEnum({
  ClickedRetry: {}
})
export type ProviderRowMessage = typeof ProviderRowMessage.Type

// The word in the pill: what the page claims, in short.
const pillLabels = {
  ok: "Operational",
  minor: "Degraded",
  major: "Partial outage",
  critical: "Major outage",
  maintenance: "Maintenance",
  error: "Unreachable",
  loading: "Checking"
} satisfies Record<ClaimTone, string>

// The pill borrows the verdict colours.
const pillVerdicts = {
  ok: "operational",
  minor: "degraded",
  major: "outage",
  critical: "outage",
  maintenance: "maintenance",
  error: "unreachable",
  loading: "loading"
} satisfies Record<ClaimTone, string>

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
    const summary = summarize(provider, reported, observed)
    const { claim } = summary
    const loading = claim.tone === "loading"

    // They say: a pill with the claim in a word, then the page's own words.
    const theySay: View.Input<ProviderRowMessage> = loading
      ? skeleton(h, "60%")
      : [
        h.span.class("pill", `verdict-${pillVerdicts[claim.tone]}`).children(
          h.span.class("dot", `verdict-${pillVerdicts[claim.tone]}`).attr("aria-hidden", "true"),
          pillLabels[claim.tone]
        ),
        h.span.class("board__claim").attr("title", claim.text).children(claim.text),
        claim.failed &&
          // Named after the provider: a list of buttons all called "Retry"
          // is ambiguous when read out of context by a screen reader.
          h.button.class("retry").attr("aria-label", `Retry ${provider.name}`)
            .disabled(reported.waiting || h.isRunning(RetryReportedStatus))
            .on("click", ProviderRowMessage.ClickedRetry())
            .children("Retry")
      ]

    // We see: the last probes, their median and the share that succeeded.
    const probed = AsyncResult.isSuccess(observed) && observed.value.probes.length > 0
    const weSee: View.Input<ProviderRowMessage> = probeArgs(provider) === undefined
      ? h.span.class("muted").children("No probe")
      : probed
      ? h.span.attr("title", probeTitle(observed.value)).children(ProbeBars(h, observed.value.probes))
      : AsyncResult.isFailure(observed)
      ? missing
      : skeleton(h, "80%")
    const p50 = probed ? latencyLabel(medianLatency(observed.value)) : missing
    const share = summary.probes?.uptime ?? missing
    // "≤100%" needs its reason close by.
    const shareTitle = probed && hidesStatus(observed.value) ? "At most: some answers hid their status" : undefined

    return h.li.class("board__row", summary.silent && "row--silent").attr("aria-busy", loading ? "true" : "false")
      .children(
        h.span.class("board__provider").children(
          h.a.attr("href", AppRoute.Provider.href({ params: { id: provider.id } })).attr("title", provider.name)
            .children(provider.name),
          h.small.class("mono").attr("title", provider.statusUrl).children(host(provider.statusUrl))
        ),
        h.span.class("board__say").attr("role", claim.failed ? "alert" : "status").children(theySay),
        h.span.class("board__see").children(weSee),
        h.span.class("board__num", "mono").children(p50),
        h.span.class("board__num", "mono").attr("title", shareTitle).children(share),
        h.span.class("board__group").attr("title", provider.group).children(provider.group ?? "")
      )
  }
})

const probeTitle = (observed: ObservedStatus): string => {
  const probe = latestProbe(observed)
  return probe === undefined
    ? missing
    : `Last probe: ${probe._tag === "ProbeFailed" ? fetchErrorLabel(probe.error, "probe") : probeAnswerLabel(probe)}`
}

// A row before its provider is known, sized like a real one: the same six
// cells, with bars where the text goes.
export const RowSkeleton = <M>(h: Html.H<M>) =>
  h.li.class("board__row").attr("aria-hidden", "true").children(
    h.span.class("board__provider").children(
      h.span.class("skeleton").style({ width: "50%" }),
      h.span.class("skeleton skeleton--small").style({ width: "70%" })
    ),
    h.span.class("board__say").children(skeleton(h, "60%")),
    h.span.class("board__see").children(skeleton(h, "80%")),
    h.span.class("board__num").children(skeleton(h, "100%")),
    h.span.class("board__num").children(skeleton(h, "100%")),
    h.span.class("board__group").children(skeleton(h, "70%"))
  )
