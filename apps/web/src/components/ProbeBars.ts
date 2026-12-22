import { type ProbeResult, timelineLength } from "@hearsay/core/domain/Observation"
import { latencies, probeTone } from "@hearsay/core/domain/Signals"
import type { Html } from "effect/ui/html"

// The last probes as small bars, newest on the right, in fixed slots so the
// row never reflows as probes arrive. A bar's height is its latency against
// the slowest in view; one that hid its status is an outline, a slow one is
// lilac and a failed one coral at full height.
export const ProbeBars = <M>(h: Html.H<M>, probes: ReadonlyArray<ProbeResult>) => {
  const recent = probes.slice(-timelineLength)
  const max = Math.max(1, ...latencies({ probes: recent }).filter((latency) => latency !== undefined))
  const tones = recent.map(probeTone)
  const tally = (wanted: (typeof tones)[number]) => tones.filter((tone) => tone === wanted).length
  const hidden = tally("reachable")
  const empty = Array.from({ length: timelineLength - recent.length }, () => null)
  return h.span.class("probe-bars").attrs({
    role: "img",
    "aria-label": `Last ${recent.length} probes: ${tally("failed")} failed, ${tally("slow")} slow${
      hidden === 0 ? "" : `, ${hidden} reachable with a hidden status`
    }`
  }).children(
    [...empty, ...recent].map((probe) =>
      probe === null
        ? h.span.class("probe-bars__bar", "probe-bars__bar--empty")
        : probe._tag === "ProbeFailed"
        ? h.span.class("probe-bars__bar", "probe-bars__bar--failed")
        : h.span.class("probe-bars__bar", `probe-bars__bar--${probeTone(probe)}`)
          .style({ height: `${Math.round(Math.max(0.35, probe.latencyMillis / max) * 100)}%` })
    )
  )
}
