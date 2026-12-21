import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Eyebrow } from "./Eyebrow.ts"
import { HeroField } from "./HeroField.ts"
import { ProbeBars } from "./ProbeBars.ts"

// What a silent outage looks like in probes: fine, then slow, then nothing.
const exampleProbes = [
  640, 690, 660, 720, 650, 630, 700, 670, 680, 645, 710, 665, 940, 1300,
  undefined, undefined, undefined, undefined, undefined, undefined
]

// The dashboard with nothing on it: what to do next on the left, and on the
// right the comparison a first provider would bring, clearly an example. It
// fills the window, so the footer starts below it as on the dashboard.
export const FirstRun = <M, R>(h: Html.H<M>, props: {
  readonly actions: View.Input<M, R>
  readonly problem: string | null
}) =>
  h.section.class("band", "first-run").children(
    HeroField(h),
    h.div.class("first-run__text").children(
      Eyebrow(h, 1, "Getting started"),
      h.h1.class("first-run__title").children("Nothing to compare yet"),
      h.p.class("first-run__lede").children(
        "Add a service you depend on. hearsay puts what its status page claims next to what your own probes see."
      ),
      props.actions,
      props.problem !== null && h.p.class("form__problem").attr("role", "alert").children(props.problem)
    ),
    h.figure.class("specimen").children(
      h.figcaption.class("specimen__caption").children("Example: a silent outage"),
      h.div.class("specimen__side").children(
        h.span.class("specimen__label").children("They say"),
        h.span.class("pill", "verdict-operational").children(
          h.span.class("dot", "verdict-operational").attr("aria-hidden", "true"),
          "All systems operational"
        )
      ),
      h.div.class("specimen__side").children(
        h.span.class("specimen__label").children("We see"),
        ProbeBars(h, exampleProbes)
      ),
      h.p.class("specimen__verdict").children("The page says fine. Your probes disagree.")
    )
  )
