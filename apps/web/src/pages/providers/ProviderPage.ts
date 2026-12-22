import { probeLabel, Testimony } from "#components/Exhibit"
import { ProviderDialog } from "#components/ProviderDialog"
import { RemoveProviderDialog } from "#components/RemoveProviderDialog"
import { Eyebrow } from "#components/Eyebrow"
import { ProbeLegend } from "#components/ProbeLegend"
import { type Bar, TimelineAxis, TimelineBars } from "#components/TimelineBars"
import {
  count,
  fetchErrorLabel,
  host,
  indicatorTone,
  integerOrMissing,
  intervalLabel,
  isAffected,
  missing,
  probeAnswerLabel,
  sinceLabel,
  timeLabel
} from "@hearsay/core/format"
import type { ProbeResult, ReportSample } from "@hearsay/core/domain/Observation"
import { groupsOf, type Provider, type ProviderStoreError, statusPageOf } from "@hearsay/core/domain/Provider"
import { claimsAtProbes, latestReport, looksLikeItsMe, probeTone } from "@hearsay/core/domain/Signals"
import { ListProviders } from "@hearsay/core/queries/ListProviders"
import { probeInterval, WatchProbes } from "@hearsay/core/queries/WatchProbes"
import { reportedInterval, WatchReported } from "@hearsay/core/queries/WatchReported"
import { summarize, verdictLabels, verdictOf } from "@hearsay/core/summary"
import { outageSince, shortTimeLabel, theySay, weSee } from "@hearsay/core/testimony"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppRoute } from "../../routes.ts"

const providerOf = (result: AsyncResult.AsyncResult<ReadonlyArray<Provider>, ProviderStoreError>, id: string) =>
  AsyncResult.isSuccess(result) ? result.value.find((provider) => provider.id === id) : undefined

// What the page claimed at one probe's moment, as a bar.
const claimBar = (sample: ReportSample | undefined): Bar =>
  sample === undefined
    ? { tone: "unknown", label: "Not read yet" }
    : sample._tag === "Reported"
    ? { tone: `claim-${indicatorTone(sample.status.indicator)}`, label: `${timeLabel(sample.at)}: ${sample.status.description}` }
    : { tone: "claim-error", label: `${timeLabel(sample.at)}: ${fetchErrorLabel(sample.error, "status page")}` }

// How one probe went, for its bar and its line in the log.
const probeOutcome = (probe: ProbeResult) => {
  const tone = probeTone(probe)
  return probe._tag === "ProbeFailed"
    ? { tone, word: probe.error._tag, detail: fetchErrorLabel(probe.error, "probe") }
    // The pill is set in capitals, so the tone is its word too.
    : { tone, word: tone, detail: probeAnswerLabel(probe) }
}

const probeBar = (probe: ProbeResult): Bar => {
  const outcome = probeOutcome(probe)
  return { tone: outcome.tone, label: `${timeLabel(probe.at)}: ${outcome.detail}` }
}

export const ProviderPageMessage = UiSchema.TaggedEnum({
  SavedProvider: {},
  RemovedProvider: {},
  ToggledProbeLog: {}
})

// Incidents listed before the rest are left to the status page itself.
const incidentPreview = 5

// The probe log shows this many of the newest probes until it's opened up.
const probeLogPreview = 8

// This page navigates, so it wraps the routes with `Router.navigable` for
// typed `push` and `replace` Commands.
const AppNavigation = Router.navigable(AppRoute)

export const ProviderPage = Html.component({
  name: "ProviderPage",
  props: Schema.Struct({ id: Schema.String }),
  // Whether the probe log shows every probe or only the newest few.
  model: Schema.Struct({ allProbes: Schema.Boolean }),
  message: ProviderPageMessage,
  // The timelines are the same entries the dashboard watches, so arriving
  // here shows the history at once and starts no new poll loop.
  queries: {
    providers: { query: ListProviders, args: () => ({}) },
    reported: {
      query: WatchReported,
      args: ({ props, queries }) => {
        const provider = providerOf(queries.providers, props.id)
        return provider === undefined ? undefined : { page: statusPageOf(provider) }
      }
    },
    // Every status page, as the dashboard watches them, for its "is it me?".
    allReported: {
      queryMany: WatchReported,
      args: ({ queries }) =>
        AsyncResult.isSuccess(queries.providers)
          ? queries.providers.value.map((provider) => ({ page: statusPageOf(provider) }))
          : []
    },
    observed: {
      query: WatchProbes,
      args: ({ props, queries }) => {
        const provider = providerOf(queries.providers, props.id)
        return provider?.probeUrl === undefined ? undefined : { url: provider.probeUrl }
      }
    }
  }
}).make({
  init: () => ({ allProbes: false }),
  update: {
    // The list refetches by itself. A changed URL changes the query args, so
    // the timelines switch to the new page's on their own.
    SavedProvider: ($) => $.model,
    // `replace`, not `push`: Back shouldn't return to a page that's gone.
    RemovedProvider: ($) => $.run(AppNavigation.Index.replace().pipe(Command.asNoop)),
    ToggledProbeLog: ($) => $.evolve({ allProbes: !$.model.allProbes })
  },
  head: ({ props, queries }) => [Head.title(providerOf(queries.providers, props.id)?.name ?? "Provider")],
  view: (h, model) => {
    const provider = providerOf(h.queries.providers, h.props.id)
    const crumbs = (...rest: ReadonlyArray<string>) =>
      h.nav.class("crumbs").attr("aria-label", "Breadcrumb").children(
        h.a.attr("href", AppRoute.Index.href()).children("All providers"),
        rest.map((crumb) => h.span.key(crumb).children(` / ${crumb}`))
      )
    if (AsyncResult.isInitial(h.queries.providers)) {
      return h.article.class("detail").children(
        h.header.class("band", "detail__header").children(crumbs(), h.p.class("muted").children("Loading…"))
      )
    }
    if (provider === undefined) {
      return h.article.class("detail").children(
        h.header.class("band", "detail__header").children(
          h.div.class("detail__heading").children(
            crumbs(),
            h.h2.class("detail__name").children("No such provider"),
            h.p.class("muted").children(`Nothing is listed as “${h.props.id}”.`)
          )
        )
      )
    }

    const reported = AsyncResult.isSuccess(h.queries.reported) ? h.queries.reported.value : { samples: [] }
    const observed = AsyncResult.isSuccess(h.queries.observed) ? h.queries.observed.value : { probes: [] }
    const report = latestReport(reported)
    const itsMe = looksLikeItsMe(
      h.queries.allReported.map(({ result }) => AsyncResult.isSuccess(result) ? latestReport(result.value) : undefined)
    )
    const now = report?.at
    const summary = summarize(provider, h.queries.reported, h.queries.observed)
    const verdict = verdictOf(summary)
    const since = summary.silent ? outageSince(observed) : undefined
    const probed = provider.probeUrl !== undefined

    const claim = report === undefined
      ? "Not read yet."
      : report._tag === "Reported"
      ? theySay(report.status)
      : `${fetchErrorLabel(report.error, "status page")}.`

    return h.article.class("detail").children(
      h.header.class("band", "detail__header").children(
        h.div.class("detail__heading").children(
          crumbs(...groupsOf([provider])),
          h.div.class("detail__title").children(
            h.h2.class("detail__name").attr("title", provider.name).children(provider.name),
            h.span.class("pill", "pill--large", `verdict-${verdict}`).children(
              `${verdictLabels[verdict].charAt(0).toUpperCase()}${verdictLabels[verdict].slice(1)}`
            )
          ),
          h.p.class("detail__meta").children(
            probed ? `Probed every ${intervalLabel(probeInterval)}, page read every ${intervalLabel(reportedInterval)}` : `Page read every ${intervalLabel(reportedInterval)}`,
            " · status page ",
            h.a.class("mono").attrs({ href: provider.statusUrl, target: "_blank", rel: "noreferrer" })
              .children(host(provider.statusUrl)),
            probed && [" · probe ", h.span.class("mono").children(probeLabel(provider.probeUrl ?? ""))]
          )
        ),
        h.div.class("detail__actions").children(
          ProviderDialog(h, {
            key: "edit-provider",
            props: {
              provider,
              groups: AsyncResult.isSuccess(h.queries.providers) ? groupsOf(h.queries.providers.value) : []
            },
            onEmit: { Saved: () => ProviderPageMessage.SavedProvider() }
          }),
          RemoveProviderDialog(h, {
            key: "remove-provider",
            props: { provider },
            onEmit: { Removed: () => ProviderPageMessage.RemovedProvider() }
          })
        )
      ),
      h.section.class("band", "exhibit").attr("aria-labelledby", h.id("claim")).children(
        h.header.class("band__header").children(
          h.div.class("band__heading").children(
            Eyebrow(h, 1, "Testimony"),
            h.div.class("band__title").children(
              h.h3.attr("id", h.id("claim")).children("The claim vs. the evidence"),
              summary.silent &&
                h.span.class("tag").children(
                  since === undefined ? "They disagree" : `They disagree since ${shortTimeLabel(since)}`
                )
            )
          )
        ),
        Testimony(h, {
          provider,
          claim,
          evidence: observed.probes.length === 0 ? undefined : weSee(observed, itsMe),
          alarm: summary.silent
        })
      ),
      h.section.class("band", "timeline").attr("aria-labelledby", h.id("timeline")).children(
        h.header.class("band__header").children(
          h.div.class("band__heading").children(
            Eyebrow(h, 2, "Timeline"),
            h.h3.attr("id", h.id("timeline")).children(`Last ${count(observed.probes.length || reported.samples.length, "check")}`)
          ),
          ProbeLegend(h)
        ),
        // With probes, the claims line up under them, one per probe. Without,
        // the page's own reads are all there is.
        h.div.class("timeline__row").children(
          h.span.class("timeline__label").children("They say"),
          probed
            ? TimelineBars(h, {
              label: "What the page claimed at each probe, oldest first",
              bars: claimsAtProbes(reported, observed).map(claimBar)
            })
            : TimelineBars(h, { label: "Status page reads, oldest first", bars: reported.samples.map(claimBar) })
        ),
        probed &&
          h.div.class("timeline__row").children(
            h.span.class("timeline__label").children("We see"),
            TimelineBars(h, { label: "Probes, oldest first", bars: observed.probes.map(probeBar) })
          ),
        h.div.class("timeline__row").children(
          h.span(),
          TimelineAxis(
            h,
            (probed ? observed.probes : reported.samples).map((sample) => shortTimeLabel(sample.at))
          )
        )
      ),
      h.div.class("band", "detail__split").children(
        probed && h.section.class("cell", "probe-log").attr("aria-labelledby", h.id("log")).children(
          h.header.class("cell__header").children(
            h.div.class("band__heading").children(
              Eyebrow(h, 3, "Our probes"),
              h.h3.attr("id", h.id("log")).children("Probe log")
            ),
            h.span.class("muted").children("newest first")
          ),
          observed.probes.length === 0
            ? h.p.class("cell__empty").children("No probes yet.")
            : h.table.class("log").children(
              h.thead.class("visually-hidden").children(h.tr(h.th("Time"), h.th("Result"), h.th("Detail"))),
              h.tbody(
                observed.probes.toReversed().slice(0, model.allProbes ? undefined : probeLogPreview).map((probe, i) => {
                  const outcome = probeOutcome(probe)
                  return h.tr.key(`${i}`).class(`log__row--${outcome.tone}`).children(
                    h.td.class("mono", "log__time").children(timeLabel(probe.at)),
                    h.td(h.span.class("log__pill").children(outcome.word)),
                    h.td.class("mono", "log__detail").children(outcome.detail)
                  )
                })
              )
            ),
          observed.probes.length > probeLogPreview &&
            h.button.class("log__more")
              .attr("aria-expanded", model.allProbes ? "true" : "false")
              .on("click", ProviderPageMessage.ToggledProbeLog())
              .children(model.allProbes ? "Show fewer" : `Show all ${observed.probes.length}`)
        ),
        h.section.class("cell", "posted").attr("aria-labelledby", h.id("posted")).children(
          h.header.class("cell__header").children(
            h.div.class("band__heading").children(
              Eyebrow(h, probed ? 4 : 3, "Their page"),
              h.h3.attr("id", h.id("posted")).children("What they've posted")
            )
          ),
          report?._tag === "Reported"
            ? h.div.class("posted__body").children(
              h.dl.class("posted__stats").children(
                h.div(
                  h.dt(report.status.incidents.length === 1 ? "active incident" : "active incidents"),
                  h.dd(integerOrMissing(report.status.incidents.length))
                ),
                report.status.components.length > 0 && h.div(
                  h.dt(`of ${count(report.status.components.length, "component")} affected`),
                  h.dd(integerOrMissing(report.status.components.filter((component) => isAffected(component.status)).length))
                )
              ),
              report.status.incidents.length === 0
                ? h.p.class("muted").children("Nothing posted right now.")
                : h.ul.class("incidents").children(
                  report.status.incidents.slice(0, incidentPreview).map((incident) =>
                    h.li.key(incident.id).children(
                      h.p.class("incidents__when").children(
                        `${incident.status} · updated ${now === undefined ? missing : sinceLabel(incident.updatedAt, now)}`
                      ),
                      h.strong.attr("title", incident.name).children(
                        incident.url === null
                          ? incident.name
                          : h.a.attrs({ href: incident.url, target: "_blank", rel: "noreferrer" }).children(incident.name)
                      ),
                      incident.latestUpdate !== null && h.p.class("incidents__body").children(incident.latestUpdate.body)
                    )
                  ),
                  report.status.incidents.length > incidentPreview &&
                    h.li.key("more").children(
                      h.a.attrs({ href: provider.statusUrl, target: "_blank", rel: "noreferrer" }).children(
                        `${count(report.status.incidents.length - incidentPreview, "more incident")} on their page →`
                      )
                    )
                )
            )
            : h.p.class("cell__empty").children(report === undefined ? "Not read yet." : claim)
        )
      )
    )
  }
})
