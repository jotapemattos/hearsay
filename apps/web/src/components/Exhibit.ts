import type { ObservedStatus } from "@hearsay/core/domain/Observation"
import type { Provider } from "@hearsay/core/domain/Provider"
import type { ReportedStatus } from "@hearsay/core/domain/ReportedStatus"
import { host } from "@hearsay/core/format"
import { outageSince, shortTimeLabel, theySay, weSee } from "@hearsay/core/testimony"
import type { Html } from "effect/ui/html"
import { AppRoute } from "../routes.ts"

// The claim and the evidence side by side, as two speech bubbles: what the
// status page says, and what our probes saw.
export const Testimony = <M>(h: Html.H<M>, provider: Provider, status: ReportedStatus, observed: ObservedStatus) => {
  const seen = weSee(observed)
  return h.div.class("testimony").children(
    h.figure.class("testimony__side").children(
      h.figcaption.class("testimony__label").children(`What they say · ${host(provider.statusUrl)}`),
      h.blockquote.class("bubble").children(`“${theySay(status)}”`)
    ),
    h.figure.class("testimony__side").children(
      h.figcaption.class("testimony__label").children(
        `What we see · ${provider.probeUrl === undefined ? "" : probeLabel(provider.probeUrl)}`
      ),
      h.p.class("bubble", "bubble--signal").children(h.strong(seen.lead), seen.detail === "" ? "" : ` ${seen.detail}`)
    )
  )
}

// A probe URL without its scheme: "my-app.vercel.app/api/health".
const probeLabel = (url: string): string => {
  const parsed = URL.parse(url)
  return parsed === null ? url : `${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname}`
}

// The provider whose page is green while our probes fail, put on the stand.
export const Exhibit = <M>(h: Html.H<M>, provider: Provider, status: ReportedStatus, observed: ObservedStatus) => {
  const since = outageSince(observed)
  return h.section.class("card", "exhibit").attr("aria-labelledby", h.id("exhibit")).children(
    h.header.class("card__header", "card__header--flush").children(
      h.div.class("card__title").children(
        h.h2.attr("id", h.id("exhibit")).children(`Exhibit A: ${provider.name}`),
        h.span.class("tag").children(`Silent outage${since === undefined ? "" : ` · since ${shortTimeLabel(since)}`}`)
      ),
      h.a.class("link-arrow").attr("href", AppRoute.Provider.href({ params: { id: provider.id } }))
        .attr("aria-label", `Open ${provider.name}'s case`)
        .children("Open case →")
    ),
    Testimony(h, provider, status, observed)
  )
}
