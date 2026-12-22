import { groupsOf, Provider } from "@hearsay/core/domain/Provider"
import { count, intervalLabel } from "@hearsay/core/format"
import { probeInterval } from "@hearsay/core/queries/WatchProbes"
import { Duration, Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppRoute } from "../routes.ts"
import { installCommand, releasesUrl, site } from "../site.ts"
import { LogoMark } from "./Logo.ts"
import { ProviderBackup } from "./ProviderBackup.ts"
import { ProviderDialog } from "./ProviderDialog.ts"

export const FooterMessage = UiSchema.TaggedEnum({
  ClickedCopyInstall: {},
  CopiedInstall: {},
  FailedCopyInstall: {},
  ClearedCopyInstall: {}
})

// What the copy button last did: nothing yet, put the line on the
// clipboard, or couldn't.
export const CopyState = Schema.Literals(["idle", "copied", "failed"])

// Writes the install line to the clipboard. `writeText` runs as the body
// starts, inside the click's listener, so it still has the click's user
// activation.
export const CopyInstall = Command.make(
  "footer/CopyInstall",
  { args: { text: Schema.String } },
  ({ text }) =>
    Effect.tryPromise(() => navigator.clipboard.writeText(text)).pipe(
      Effect.match({
        onSuccess: () => FooterMessage.CopiedInstall(),
        onFailure: () => FooterMessage.FailedCopyInstall()
      })
    )
)

// The button says what happened for a moment, then goes back to "Copy".
// `switch`: copying again restarts the wait.
export const ClearCopyInstall = Command.make(
  "footer/ClearCopyInstall",
  { mode: "switch" },
  () => Effect.sleep(Duration.seconds(2)).pipe(Effect.as(FooterMessage.ClearedCopyInstall()))
)

const CopyIcon = <M>(h: Html.H<M>) =>
  h.svg.attrs({ width: "14", height: "14", viewBox: "0 0 14 14", "aria-hidden": "true" }).children(
    h.path.attrs({ d: "M4.5 4.5h8v8h-8zM9.5 4.5v-3h-8v8h3", fill: "none", stroke: "currentColor", "stroke-width": "1.4" })
  )

const TickIcon = <M>(h: Html.H<M>) =>
  h.svg.attrs({ width: "14", height: "14", viewBox: "0 0 14 14", "aria-hidden": "true" }).children(
    h.path.attrs({ d: "M2 7.5l3.2 3.2L12 3.8", fill: "none", stroke: "currentColor", "stroke-width": "1.6" })
  )

// An outbound link: it opens in a new tab and says so.
const External = <M>(h: Html.H<M>, href: string, label: string) =>
  h.a.class("footer__link").attrs({ href, target: "_blank", rel: "noreferrer" }).children(
    label,
    h.span.class("footer__arrow").attr("aria-hidden", "true").children("↗"),
    h.span.class("visually-hidden").children(" (opens in a new tab)")
  )

// The page's last band: what hearsay is, your list and what you can do with
// it, the terminal app, and where the numbers come from. Under it, who made
// it, and the wordmark set huge and cut off by the window's edge.
export const Footer = Html.component({
  name: "Footer",
  // `emptyList`: the list loaded with nothing on it, so the page itself
  // offers adding and importing. A list that couldn't be read isn't empty.
  props: Schema.Struct({ providers: Schema.Array(Provider), emptyList: Schema.optionalKey(Schema.Boolean) }),
  model: Schema.Struct({ copy: CopyState }),
  message: FooterMessage
}).make({
  init: () => ({ copy: "idle" as const }),
  update: {
    ClickedCopyInstall: ($) => $.run(CopyInstall.make({ text: installCommand })),
    CopiedInstall: ($) => $.evolve({ copy: "copied" }).run(ClearCopyInstall.make({})),
    FailedCopyInstall: ($) => $.evolve({ copy: "failed" }).run(ClearCopyInstall.make({})),
    ClearedCopyInstall: ($) => $.evolve({ copy: "idle" })
  },
  view: (h, model) => {
    const { providers } = h.props
    const groups = groupsOf(providers)
    const heading = (id: string, label: string) => h.h2.class("footer__title").attr("id", id).children(label)
    const ids = { list: h.id("list"), terminal: h.id("terminal"), data: h.id("data") }

    return h.footer.class("footer").children(
      h.div.class("footer__grid").children(
        h.div.class("footer__brand").children(
          h.a.class("logo").attrs({ href: AppRoute.Index.href(), "aria-label": "hearsay, all providers" }).children(
            LogoMark(h),
            "hearsay"
          ),
          h.p.class("footer__tagline").children("Is it me, or is it them?"),
          h.p.class("footer__lede").children(
            "What vendors' status pages claim, next to what your own probes see."
          )
        ),
        h.section.class("footer__col").attr("aria-labelledby", ids.list).children(
          heading(ids.list, "Your list"),
          h.p.class("footer__text").children(
            providers.length === 0
              ? "Nothing watched yet. Add a provider, or import a list you exported."
              : [
                count(providers.length, "provider"),
                ...(groups.length === 0 ? [] : [count(groups.length, "folder")])
              ].join(" and ") + ", saved in this browser."
          ),
          !h.props.emptyList && h.div.class("footer__actions").children(
            ProviderDialog(h, {
              key: "footer-add-provider",
              props: { provider: null, groups, emptyList: providers.length === 0 },
              onEmit: { Saved: () => undefined }
            }),
            ProviderBackup(h, { key: "footer-backup", props: { providers } })
          )
        ),
        h.section.class("footer__col").attr("aria-labelledby", ids.terminal).children(
          heading(ids.terminal, "In your terminal"),
          h.p.class("footer__text").children("The same board as a terminal app, with its own saved list."),
          h.div.class("install").children(
            h.code.class("install__line").children(
              h.span.class("install__prompt").attr("aria-hidden", "true").children("$"),
              installCommand
            ),
            h.button.class("install__copy").attrs({
              type: "button",
              "aria-label": "Copy the install command",
              "data-state": model.copy
            }).on("click", FooterMessage.ClickedCopyInstall()).children(
              h.span.class("install__face install__face--idle").children(CopyIcon(h), "Copy"),
              h.span.class("install__face install__face--copied").attr("aria-hidden", "true").children(TickIcon(h), "Copied")
            ),
            // Announces the result; the button's own label stays the same.
            h.span.class("visually-hidden").attr("role", "status").children(
              model.copy === "copied" ? "Copied to the clipboard" : model.copy === "failed" ? "Couldn't copy. Select the line instead." : ""
            )
          ),
          h.p.class("footer__note").children(
            `With ${site.tuiRuntime}. `,
            External(h, site.npmUrl, "npm")
          ),
          // Only once the repository is public: until then the link would
          // be a 404.
          site.repoUrl !== null &&
            h.p.class("footer__note").children(
              "No Bun? ",
              External(h, releasesUrl(site.repoUrl), "Download a binary"),
              " for macOS, Linux or Windows."
            )
        ),
        h.section.class("footer__col").attr("aria-labelledby", ids.data).children(
          heading(ids.data, "Where it comes from"),
          h.dl.class("footer__defs").children(
            h.dt("They say"),
            h.dd("Each vendor's public status page, read by your browser."),
            h.dt("We see"),
            h.dd(`A probe every ${intervalLabel(probeInterval)} from your browser, so it's your network's view.`),
            h.dt("Kept"),
            h.dd("In this browser only. There's no hearsay server.")
          )
        )
      ),
      h.div.class("footer__base").children(
        h.p.children(`© ${site.year} ${site.author} · ${site.licence} licence`),
        h.p.class("footer__base-links").children(
          "Built on ",
          External(h, site.effectUrl, "Effect UI"),
          site.repoUrl !== null && External(h, site.repoUrl, "Source")
        )
      ),
      h.div.class("footer__mark").attr("aria-hidden", "true").children(h.span("hearsay"))
    )
  }
})
