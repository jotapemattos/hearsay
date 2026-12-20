import type { ObservedStatus } from "@hearsay/core/domain/Observation"
import type { Provider } from "@hearsay/core/domain/Provider"
import type { ReportedStatus } from "@hearsay/core/domain/ReportedStatus"
import { host } from "@hearsay/core/format"
import { type Evidence, outageSince, shortTimeLabel, theySay, weSee } from "@hearsay/core/testimony"
import type { Html } from "effect/ui/html"
import { AppRoute } from "../routes.ts"
import { Eyebrow } from "./Eyebrow.ts"

// The claim and the evidence side by side, as two speech bubbles: what the
// status page says, and what our probes saw. The evidence turns yellow when
// it contradicts the claim.
export const Testimony = <M>(h: Html.H<M>, testimony: {
  readonly provider: Provider
  readonly claim: string
  // Undefined without a probe URL or before the first probe.
  readonly evidence: Evidence | undefined
  readonly alarm: boolean
}) => {
  const { claim, evidence, provider } = testimony
  return h.div.class("testimony").children(
    h.figure.class("testimony__side").children(
      h.figcaption.class("testimony__label").children(`What they say · ${host(provider.statusUrl)}`),
      h.blockquote.class("bubble").children(`“${claim}”`)
    ),
    h.figure.class("testimony__side").children(
      h.figcaption.class("testimony__label").children(
        provider.probeUrl === undefined ? "What we see" : `What we see · ${probeLabel(provider.probeUrl)}`
      ),
      h.p.class("bubble", testimony.alarm && "bubble--alarm").children(
        evidence === undefined
          ? provider.probeUrl === undefined ? "Nothing: this provider has no probe URL." : "No probes yet."
          : [h.strong(evidence.lead), evidence.detail === "" ? "" : ` ${evidence.detail}`]
      )
    )
  )
}

// A probe URL without its scheme: "my-app.vercel.app/api/health".
export const probeLabel = (url: string): string => {
  const parsed = URL.parse(url)
  return parsed === null ? url : `${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname}`
}

// The provider whose page is green while our probes fail, put on the stand.
export const Exhibit = <M>(h: Html.H<M>, provider: Provider, status: ReportedStatus, observed: ObservedStatus) => {
  const since = outageSince(observed)
  // The case on the left, the testimony on the right.
  return h.section.class("band", "exhibit", "exhibit--stand").attr("aria-labelledby", h.id("exhibit")).children(
    h.header.class("exhibit__case").children(
      h.div.class("band__heading").children(
        Eyebrow(h, 2, "On the stand"),
        h.h2.class("exhibit__name").attr("id", h.id("exhibit")).children(
          h.span.class("exhibit__label").children("Exhibit A: "),
          provider.name
        ),
        h.span.class("tag").children(`Silent outage${since === undefined ? "" : ` · since ${shortTimeLabel(since)}`}`)
      ),
      h.a.class("link-arrow").attr("href", AppRoute.Provider.href({ params: { id: provider.id } }))
        .attr("aria-label", `Open ${provider.name}'s case`)
        .children("Open case →")
    ),
    Testimony(h, { provider, claim: theySay(status), evidence: weSee(observed), alarm: true })
  )
}
