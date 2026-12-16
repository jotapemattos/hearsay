import { timelineLength } from "@hearsay/core/domain/Observation"
import type { Html } from "effect/ui/html"

const width = 80
const height = 20
const slot = width / (timelineLength - 1)

// Latency over the last probes as a line, newest on the right, with a red
// tick at the bottom for each failed probe. Slots are fixed, so the line
// grows from the right as probes arrive and never rescales sideways.
export const Sparkline = <M>(h: Html.H<M>, latencies: ReadonlyArray<number | undefined>) => {
  const offset = timelineLength - latencies.length
  const max = Math.max(1, ...latencies.filter((latency) => latency !== undefined))
  const y = (latency: number) => (height - 2 - (latency / max) * (height - 4)).toFixed(1)

  // A failed probe breaks the line, so each run of successes is its own path.
  // A success between two failures has no neighbour to join; it gets a dot,
  // like the newest probe.
  const segments: Array<string> = []
  const dots: Array<{ readonly x: string; readonly y: string }> = []
  let current = ""
  latencies.forEach((latency, i) => {
    const x = ((offset + i) * slot).toFixed(1)
    const previous = latencies[i - 1]
    const next = latencies[i + 1]
    if (latency === undefined) {
      if (current !== "") segments.push(current)
      current = ""
      return
    }
    current += `${current === "" ? "M" : "L"}${x} ${y(latency)}`
    if (i === latencies.length - 1 || (previous === undefined && next === undefined)) {
      dots.push({ x, y: y(latency) })
    }
  })
  if (current !== "") segments.push(current)

  return h.svg.class("sparkline").attrs({
    viewBox: `0 0 ${width} ${height}`,
    width: `${width}`,
    height: `${height}`,
    role: "img",
    "aria-label": `Latency of the last ${latencies.length} probes`
  }).children(
    segments.map((d) => h.path.attrs({ d, fill: "none", stroke: "currentColor", "stroke-width": "1.5" })),
    dots.map(({ x, y }) => h.circle.attrs({ cx: x, cy: y, r: "2", fill: "currentColor" })),
    latencies.flatMap((latency, i) =>
      latency === undefined
        ? [h.path.class("sparkline__failure").attr("d", `M${((offset + i) * slot).toFixed(1)} ${height - 4}v4`)]
        : []
    )
  )
}
