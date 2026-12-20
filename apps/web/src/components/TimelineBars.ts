import { timelineLength } from "@hearsay/core/domain/Observation"
import type { Html } from "effect/ui/html"

export interface Bar {
  // A class suffix: `bars__bar--${tone}` picks the colour.
  readonly tone: string
  readonly label: string
}

// One timeline as a row of `timelineLength` fixed slots, newest on the right.
// Empty slots stay visible, so two rows line up slot for slot and nothing
// moves as samples arrive.
export const TimelineBars = <M>(h: Html.H<M>, options: {
  readonly label: string
  readonly bars: ReadonlyArray<Bar>
}) => {
  const bars = options.bars.slice(-timelineLength)
  const empty = Array.from({ length: timelineLength - bars.length }, () => undefined)
  return h.ol.class("bars").attr("aria-label", options.label).children(
    [...empty, ...bars].map((bar, i) =>
      bar === undefined
        ? h.li.key(`slot-${i}`).class("bars__bar", "bars__bar--empty").attr("aria-hidden", "true")
        : h.li.key(`slot-${i}`).class("bars__bar", `bars__bar--${bar.tone}`).attr("title", bar.label)
          .children(h.span.class("visually-hidden").children(bar.label))
    )
  )
}

// Times under the bars: one label per `every` slots, aligned to the slots
// they name.
export const TimelineAxis = <M>(h: Html.H<M>, times: ReadonlyArray<string>, every = 5) => {
  const recent = times.slice(-timelineLength)
  const offset = timelineLength - recent.length
  return h.div.class("bars", "bars__axis").attr("aria-hidden", "true").children(
    Array.from({ length: timelineLength }, (_, slot) => {
      const time = slot % every === 0 || slot === timelineLength - 1 ? recent[slot - offset] : undefined
      return h.span.key(`tick-${slot}`).children(time ?? "")
    })
  )
}
