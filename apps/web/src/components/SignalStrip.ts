import type { Provider } from "@hearsay/core/domain/Provider"
import { silentOutage } from "@hearsay/core/domain/Signals"
import type { Html } from "effect/ui/html"
import { AppRoute } from "../routes.ts"

// The answer to "is it me or is it them?", above the rows. It shows nothing
// while everything agrees.
export const SignalStrip = <M>(h: Html.H<M>, signals: {
  readonly itsMe: boolean
  readonly silent: ReadonlyArray<Provider>
}) =>
  signals.itsMe
    ? h.section.class("strip strip--me").attr("role", "status").children(
      h.strong("It's probably you."),
      " No status page could be reached. Check your connection."
    )
    : signals.silent.length > 0
    ? h.section.class("strip strip--silent").attr("role", "status").children(
      h.strong("Silent outage"),
      h.span.class("strip__detail").children(
        ` Their page says all is well, but at least ${silentOutage.failureThreshold * 100}% of our recent probes failed: `
      ),
      h.span.class("strip__names").children(
        signals.silent.map((provider, i) =>
          h.span.key(provider.id).children(
            i > 0 ? ", " : "",
            h.a.attr("href", AppRoute.Provider.href({ params: { id: provider.id } })).children(provider.name)
          )
        )
      )
    )
    : null
