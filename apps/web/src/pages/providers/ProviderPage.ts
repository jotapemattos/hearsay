import { ProviderDialog } from "#components/ProviderDialog"
import { RemoveProviderDialog } from "#components/RemoveProviderDialog"
import { TimelineBars } from "#components/TimelineBars"
import {
  count,
  fetchErrorLabel,
  host,
  indicatorTone,
  latencyLabel,
  missing,
  sinceLabel,
  timeLabel,
  uptimeLabel
} from "@hearsay/core/format"
import type { ObservedStatus, ReportedTimeline } from "@hearsay/core/domain/Observation"
import { type Provider, type ProviderStoreError, statusPageOf } from "@hearsay/core/domain/Provider"
import { isSilentOutage, latencies, latestReport, uptime } from "@hearsay/core/domain/Signals"
import { ListProviders } from "@hearsay/core/queries/ListProviders"
import { WatchProbes } from "@hearsay/core/queries/WatchProbes"
import { WatchReported } from "@hearsay/core/queries/WatchReported"
import { Array, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppRoute } from "../../routes.ts"

const providerOf = (result: AsyncResult.AsyncResult<ReadonlyArray<Provider>, ProviderStoreError>, id: string) =>
  AsyncResult.isSuccess(result) ? result.value.find((provider) => provider.id === id) : undefined

const reportedBars = (timeline: ReportedTimeline) =>
  timeline.samples.map((sample) =>
    sample._tag === "Reported"
      ? { tone: indicatorTone(sample.status.indicator), label: `${timeLabel(sample.at)}: ${sample.status.description}` }
      : { tone: "error", label: `${timeLabel(sample.at)}: ${fetchErrorLabel(sample.error, "status page")}` }
  )

const observedBars = (observed: ObservedStatus) => {
  const max = Math.max(1, ...latencies(observed).filter((latency) => latency !== undefined))
  return observed.probes.map((probe) =>
    probe._tag === "ProbeOk"
      ? {
        tone: "ok",
        label: `${timeLabel(probe.at)}: ${latencyLabel(probe.latencyMillis)}`,
        height: probe.latencyMillis / max
      }
      : { tone: "error", label: `${timeLabel(probe.at)}: ${fetchErrorLabel(probe.error, "probe")}` }
  )
}

export const ProviderPageMessage = UiSchema.TaggedEnum({
  SavedProvider: {},
  RemovedProvider: {}
})

// This page navigates, so it wraps the routes with `Router.navigable` for
// typed `push` and `replace` Commands.
const AppNavigation = Router.navigable(AppRoute)

export const ProviderPage = Html.component({
  name: "ProviderPage",
  props: Schema.Struct({ id: Schema.String }),
  model: Schema.Null,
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
    observed: {
      query: WatchProbes,
      args: ({ props, queries }) => {
        const provider = providerOf(queries.providers, props.id)
        return provider?.probeUrl === undefined ? undefined : { url: provider.probeUrl }
      }
    }
  }
}).make({
  init: () => null,
  update: {
    // The list refetches by itself. A changed URL changes the query args, so
    // the timelines switch to the new page's on their own.
    SavedProvider: ($) => $.model,
    // `replace`, not `push`: Back shouldn't return to a page that's gone.
    RemovedProvider: ($) => $.run(AppNavigation.Index.replace().pipe(Command.asNoop))
  },
  head: ({ props, queries }) => [Head.title(providerOf(queries.providers, props.id)?.name ?? "Provider")],
  view: (h) => {
    const provider = providerOf(h.queries.providers, h.props.id)
    const back = h.a.class("back").attr("href", AppRoute.Index.href()).children("← All providers")
    if (AsyncResult.isInitial(h.queries.providers)) return h.article(back, h.p.class("muted").children("Loading…"))
    if (provider === undefined) {
      return h.article(back, h.h2("No such provider"), h.p.class("muted").children(`Nothing is listed as “${h.props.id}”.`))
    }

    const reported = AsyncResult.isSuccess(h.queries.reported) ? h.queries.reported.value : { samples: [] }
    const observed = AsyncResult.isSuccess(h.queries.observed) ? h.queries.observed.value : { probes: [] }
    const report = latestReport(reported)
    const now = report?.at
    const silent = isSilentOutage(reported, observed)

    return h.article.class("detail").children(
      back,
      h.header.class("detail__header").children(
        h.div.class("detail__title").children(
          h.h2.attr("title", provider.name).children(provider.name),
          h.div.class("detail__actions").children(
            ProviderDialog(h, {
              key: "edit-provider",
              props: {
                provider,
                groups: AsyncResult.isSuccess(h.queries.providers)
                  ? Array.dedupe(h.queries.providers.value.map(({ group }) => group))
                  : []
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
        h.p.class("muted").children(
          h.a.attrs({ href: provider.statusUrl, target: "_blank", rel: "noreferrer" }).children(host(provider.statusUrl)),
          ` · ${provider.group}`
        ),
        silent && h.p.class("strip strip--silent").attr("role", "status").children(
          h.strong("Silent outage."),
          " Their page says all is well, but most of our recent probes failed."
        )
      ),
      h.dl.class("facts").children(
        h.div(
          h.dt("They say"),
          h.dd(
            report === undefined
              ? missing
              : report._tag === "Reported"
              ? report.status.description
              : fetchErrorLabel(report.error, "status page")
          )
        ),
        h.div(h.dt("Uptime, last probes"), h.dd(uptimeLabel(uptime(observed)))),
        h.div(
          h.dt("Latest latency"),
          h.dd(latencyLabel(latencies(observed).at(-1)))
        )
      ),
      h.section.class("timelines").children(
        h.h3("They say"),
        TimelineBars(h, { label: "Status page reads, oldest first", bars: reportedBars(reported) }),
        h.h3("We see"),
        provider.probeUrl === undefined
          ? h.p.class("muted").children("This provider has no probe URL.")
          : TimelineBars(h, { label: "Probes, oldest first", bars: observedBars(observed) })
      ),
      report?._tag === "Reported" && report.status.incidents.length > 0 &&
        h.section.children(
          h.h3(count(report.status.incidents.length, "active incident")),
          h.ul.class("incidents").children(
            report.status.incidents.map((incident) =>
              h.li.key(incident.id).children(
                h.strong.attr("title", incident.name).children(
                  incident.url === null
                    ? incident.name
                    : h.a.attrs({ href: incident.url, target: "_blank", rel: "noreferrer" }).children(incident.name)
                ),
                h.p.class("muted").children(
                  `${incident.status} · updated ${now === undefined ? missing : sinceLabel(incident.updatedAt, now)}`
                ),
                incident.latestUpdate !== null && h.p.class("incident__body").children(incident.latestUpdate.body)
              )
            )
          )
        ),
      provider.probeUrl !== undefined && h.section.children(
        h.h3("Probe log"),
        observed.probes.length === 0
          ? h.p.class("muted").children("No probes yet.")
          : h.table.class("log").children(
            h.thead(h.tr(h.th("Time"), h.th("Result"), h.th("Latency"))),
            h.tbody(
              observed.probes.toReversed().map((probe, i) =>
                h.tr.key(`${i}`).children(
                  h.td(timeLabel(probe.at)),
                  h.td.class(probe._tag === "ProbeFailed" && "row__status--error").children(
                    probe._tag === "ProbeOk" ? "OK" : fetchErrorLabel(probe.error, "probe")
                  ),
                  h.td(probe._tag === "ProbeOk" ? latencyLabel(probe.latencyMillis) : missing)
                )
              )
            )
          )
      )
    )
  }
})
