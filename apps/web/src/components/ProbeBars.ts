import { timelineLength } from "@hearsay/core/domain/Observation"
import { slowLatencyMillis } from "@hearsay/core/domain/Signals"
import type { Html } from "effect/ui/html"

// The last probes as small bars, newest on the right, in fixed slots so the
// row never reflows as probes arrive. A bar's height is its latency against
// the slowest in view; a slow one is orange and a failed one red at full
// height.
export const ProbeBars = <M>(h: Html.H<M>, latencies: ReadonlyArray<number | undefined>) => {
  const recent = latencies.slice(-timelineLength)
  const max = Math.max(1, ...recent.filter((latency) => latency !== undefined))
  const failed = recent.filter((latency) => latency === undefined).length
  const slow = recent.filter((latency) => latency !== undefined && latency > slowLatencyMillis).length
  const empty = Array.from({ length: timelineLength - recent.length }, () => null)
  return h.span.class("probe-bars").attrs({
    role: "img",
    "aria-label": `Last ${recent.length} probes: ${failed} failed, ${slow} slow`
  }).children(
    [...empty, ...recent].map((latency) =>
      latency === null
        ? h.span.class("probe-bars__bar", "probe-bars__bar--empty")
        : latency === undefined
        ? h.span.class("probe-bars__bar", "probe-bars__bar--failed")
        : h.span.class("probe-bars__bar", latency > slowLatencyMillis && "probe-bars__bar--slow")
          .style({ height: `${Math.round(Math.max(0.35, latency / max) * 100)}%` })
    )
  )
}
