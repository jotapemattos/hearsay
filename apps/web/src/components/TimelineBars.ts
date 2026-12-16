import { timelineLength } from "@hearsay/core/domain/Observation"
import type { Html } from "effect/ui/html"

export interface Bar {
  readonly tone: string
  readonly label: string
  // 0 to 1, how tall the bar is drawn. Bars without a measure are full height.
  readonly height?: number
}

// A timeline as a row of `timelineLength` fixed slots, newest on the right.
// Empty slots stay visible, so two timelines line up sample for sample and
// nothing moves as samples arrive.
export const TimelineBars = <M>(h: Html.H<M>, options: {
  readonly label: string
  readonly bars: ReadonlyArray<Bar>
}) => {
  const empty = Array.from({ length: Math.max(0, timelineLength - options.bars.length) }, () => undefined)
  return h.ol.class("bars").attr("aria-label", options.label).children(
    [...empty, ...options.bars.slice(-timelineLength)].map((bar, i) =>
      bar === undefined
        ? h.li.key(`empty-${i}`).class("bars__slot").attr("aria-hidden", "true")
        : h.li.key(`bar-${i}`).class("bars__slot").attr("title", bar.label).children(
          h.span.class("bars__bar", `tone-${bar.tone}`)
            .style({ height: `${Math.round(Math.max(0.12, Math.min(1, bar.height ?? 1)) * 100)}%` })
            .attr("aria-label", bar.label)
        )
    )
  )
}
