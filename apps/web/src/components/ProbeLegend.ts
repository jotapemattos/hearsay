import { slowLatencyMillis } from "@hearsay/core/domain/Signals"
import { intervalLabel } from "@hearsay/core/format"
import { Duration } from "effect"
import type { Html } from "effect/ui/html"

// What a probe bar's colour means, wherever probe bars are drawn.
export const ProbeLegend = <M>(h: Html.H<M>) =>
  h.ul.class("legend").attr("aria-label", "Legend").children(
    h.li.children(h.span.class("legend__swatch", "bars__bar--ok"), "ok"),
    h.li.children(
      h.span.class("legend__swatch", "bars__bar--slow"),
      `slow > ${intervalLabel(Duration.millis(slowLatencyMillis))}`
    ),
    h.li.attr("title", "It answered, but the browser hid the status").children(
      h.span.class("legend__swatch", "bars__bar--reachable"),
      "reachable"
    ),
    h.li.children(h.span.class("legend__swatch", "bars__bar--failed"), "failed")
  )
