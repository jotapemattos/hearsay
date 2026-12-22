import { RetryReportedStatus } from "@hearsay/core/commands/RetryReportedStatus"
import type { ProbeResult, ReportSample } from "@hearsay/core/domain/Observation"
import { type Provider, type ProviderStoreError, statusPageOf } from "@hearsay/core/domain/Provider"
import { latestReport } from "@hearsay/core/domain/Signals"
import { fetchErrorLabel, host, indicatorTone, latencyLabel, missing, probeAnswerLabel, timeLabel } from "@hearsay/core/format"
import { ListProviders } from "@hearsay/core/queries/ListProviders"
import { WatchProbes } from "@hearsay/core/queries/WatchProbes"
import { WatchReported } from "@hearsay/core/queries/WatchReported"
import { summarize } from "@hearsay/core/summary"
import { OpenTui, OpenTuiSubscription } from "@effect/ui-opentui"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema, type View } from "effect/ui"
import { sparkline } from "../components/blocks.ts"
import { color, toneColor } from "../components/theme.ts"
import { AppRoute } from "../routes.ts"

const AppNavigation = Router.navigable(AppRoute)

export const ProviderScreenMessage = UiSchema.TaggedEnum({
  RequestedRetry: {},
  RequestedEdit: {}
})
export type ProviderScreenMessage = typeof ProviderScreenMessage.Type

const providerOf = (result: AsyncResult.AsyncResult<ReadonlyArray<Provider>, ProviderStoreError>, id: string) =>
  AsyncResult.isSuccess(result) ? result.value.find((provider) => provider.id === id) : undefined

// How many probes the log shows, newest first.
const logLength = 10

export const ProviderScreen = OpenTui.component({
  name: "ProviderScreen",
  // Off while the edit form covers it: see `DashboardScreen`.
  props: Schema.Struct({ id: Schema.String, active: Schema.Boolean }),
  model: Schema.Null,
  message: ProviderScreenMessage,
  // The dashboard's entries: the history is there at once.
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
    RequestedRetry: ($) => {
      const provider = providerOf($.queries.providers, $.props.id)
      return provider === undefined ? $.model : $.run(RetryReportedStatus.make({ page: statusPageOf(provider) }))
    },
    RequestedEdit: ($) =>
      providerOf($.queries.providers, $.props.id) === undefined
        ? $.model
        : $.run(AppNavigation.EditProvider.push({ params: { id: $.props.id } }).pipe(Command.asNoop))
  },
  subscriptions: ({ props }) =>
    props.active
      ? [OpenTuiSubscription.shortcuts([
        { key: "r", message: ProviderScreenMessage.RequestedRetry() },
        { key: "e", message: ProviderScreenMessage.RequestedEdit() }
      ])]
      : [],
  head: ({ props, queries }) => [Head.title(`${providerOf(queries.providers, props.id)?.name ?? "Provider"} · hearsay`)],
  view: (h) => {
    const provider = providerOf(h.queries.providers, h.props.id)
    const footer = h.text.style({ fg: color.muted }).children(
      h.b("↑↓"), " scroll  ", h.b("Esc"), " back  ", h.b("r"), " retry  ", h.b("e"), " edit  ", h.b("q"), " quit"
    )
    // The body scrolls when it's taller than the terminal: focused, the
    // scrollbox takes the arrow keys itself. Focus follows `active`, so it
    // comes back once the edit form closes. Its children keep their height
    // rather than shrink to fit.
    const frame = (title: string, ...children: ReadonlyArray<OpenTui.NoTextInput<ProviderScreenMessage>>) =>
      h.box.style({ flexDirection: "column", paddingX: 1, border: true, flexGrow: 1 }).title(` ${title} `).children(
        h.scrollbox.focused(h.props.active).style({ flexGrow: 1 }).children(...children),
        footer
      )

    if (provider === undefined) {
      return frame(
        "No such provider",
        h.text.style({ fg: color.muted }).children(
          AsyncResult.isInitial(h.queries.providers) ? "Loading…" : `Nothing is listed as “${h.props.id}”.`
        )
      )
    }

    const summary = summarize(provider, h.queries.reported, h.queries.observed)
    const samples: ReadonlyArray<ReportSample> = AsyncResult.isSuccess(h.queries.reported)
      ? h.queries.reported.value.samples
      : []
    const probes: ReadonlyArray<ProbeResult> = AsyncResult.isSuccess(h.queries.observed)
      ? h.queries.observed.value.probes
      : []
    const report = latestReport({ samples })
    const latest = probes.at(-1)

    const label = (text: string) => h.text.style({ fg: color.muted, width: 10, flexShrink: 0 }).children(text)
    const line = (name: string, ...value: ReadonlyArray<View.Input<ProviderScreenMessage>>) =>
      h.box.style({ flexDirection: "row", flexShrink: 0 }).children(
        label(name),
        h.text.style({ wrapMode: "none", truncate: true }).children(...value)
      )

    return frame(
      provider.name,
      h.text.style({ fg: color.muted, wrapMode: "none", truncate: true, marginTop: 1, flexShrink: 0 }).children(
        [host(provider.statusUrl), ...(provider.group ? [provider.group] : [])].join(" · ")
      ),
      summary.silent &&
        h.text.style({ fg: color.yellow, marginTop: 1, flexShrink: 0 }).children(
          h.b("Silent outage."),
          " Their page says all is well, but most of our recent probes failed."
        ),
      h.box.style({ flexDirection: "column", marginTop: 1, flexShrink: 0 }).children(
        line(
          "They say",
          h.span.style({ fg: toneColor(summary.claim.tone) }).children("● "),
          summary.claim.text
        ),
        line("Uptime", summary.probes?.uptime ?? "No probe URL"),
        line(
          "Latency",
          latencyLabel(latest === undefined || latest._tag === "ProbeFailed" ? undefined : latest.latencyMillis)
        )
      ),
      // The two timelines, sample for sample, oldest on the left.
      h.box.style({ flexDirection: "column", marginTop: 1, flexShrink: 0 }).children(
        line(
          "They say",
          ...samples.map((sample) =>
            h.span.style({ fg: sample._tag === "Reported" ? toneColor(indicatorTone(sample.status.indicator)) : color.red })
              .children("█")
          )
        ),
        line(
          "We see",
          ...(summary.probes === undefined
            ? [h.span.style({ fg: color.muted }).children("no probe")]
            : sparkline(summary.probes.recent).map(({ char, tone }) =>
              h.span.style({ fg: tone === "failed" ? color.red : tone === "reachable" ? color.text : color.green }).children(char)
            ))
        )
      ),
      report?._tag === "Reported" && report.status.incidents.length > 0 &&
        h.box.style({ flexDirection: "column", marginTop: 1, flexShrink: 0 }).children(
          h.text(h.b("Incidents")),
          ...report.status.incidents.map((incident) =>
            h.text.style({ wrapMode: "none", truncate: true }).children(
              h.span.style({ fg: color.yellow }).children("▲ "),
              incident.name,
              h.span.style({ fg: color.muted }).children(` · ${incident.status}`)
            )
          )
        ),
      provider.probeUrl !== undefined &&
        h.box.style({ flexDirection: "column", marginTop: 1, flexShrink: 0 }).children(
          h.text(h.b("Probe log")),
          ...(probes.length === 0
            ? [h.text.style({ fg: color.muted }).children("No probes yet.")]
            : probes.toReversed().slice(0, logLength).map((probe) =>
              h.box.style({ flexDirection: "row", flexShrink: 0 }).children(
                h.text.style({ width: 14, flexShrink: 0, fg: color.muted }).children(timeLabel(probe.at)),
                h.text.style({ width: 30, flexShrink: 0, fg: probe._tag === "ProbeFailed" ? color.red : color.text }).children(
                  probe._tag === "ProbeFailed" ? fetchErrorLabel(probe.error, "probe") : probe._tag === "ProbeOk" ? "OK" : "Reachable"
                ),
                h.text.style({ fg: color.muted }).children(probe._tag === "ProbeFailed" ? missing : probeAnswerLabel(probe))
              )
            ))
        )
    )
  }
})
