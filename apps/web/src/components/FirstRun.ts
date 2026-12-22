import { Timeout } from "@hearsay/core/domain/FetchError"
import type { ProbeResult } from "@hearsay/core/domain/Observation"
import { DateTime } from "effect"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { Eyebrow } from "./Eyebrow.ts"
import { HeroField } from "./HeroField.ts"
import { ProbeBars } from "./ProbeBars.ts"

// What a silent outage looks like in probes: fine, then slow, then nothing.
const exampleAt = DateTime.makeUnsafe("2026-12-16T09:30:00Z")
const exampleError = new Timeout({ url: "https://api.example.com", afterMillis: 10_000 })
const exampleProbes: ReadonlyArray<ProbeResult> = [
  ...[640, 690, 660, 720, 650, 630, 700, 670, 680, 645, 710, 665, 940, 1300].map((latencyMillis) => ({
    _tag: "ProbeOk" as const,
    at: exampleAt,
    latencyMillis,
    status: 200
  })),
  ...Array.from({ length: 6 }, () => ({ _tag: "ProbeFailed" as const, at: exampleAt, error: exampleError }))
]

// The page's heading, where focus goes when the last provider is removed.
export const FirstRunTitle = Html.ref("FirstRun.title", "h1")

// The dashboard with nothing on it: every way to start in one card, the
// starters first and your own providers under them, and beside it the
// comparison a first provider would bring, clearly an example. It fills the
// window, so the footer starts below it as on the dashboard.
export const FirstRun = <M, S, O>(
  h: Html.H<M>,
  choices: { readonly starters: View.Input<M, S>; readonly own: View.Input<M, O> }
) =>
  h.section.class("band", "first-run").children(
    HeroField(h),
    h.div.class("first-run__text").children(
      Eyebrow(h, 1, "Getting started"),
      h.h1.class("first-run__title").ref(FirstRunTitle).attr("tabindex", "-1").children("Nothing to compare yet"),
      h.p.class("first-run__lede").children(
        "Start with a few common services, or bring your own. hearsay puts what they claim next to what your probes see."
      )
    ),
    h.div.class("choices-card").children(
      choices.starters,
      h.section.class("own").attr("aria-labelledby", h.id("own")).children(
        h.h2.class("choice__title").attr("id", h.id("own")).children("Or bring your own"),
        choices.own
      )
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
