import type { ObservedStatus, ProbeResult, ReportedTimeline } from "#domain/Observation"
import type { Provider } from "#domain/Provider"
import { hidesStatus, isSilentOutage, latestProbe, latestReport, uptime } from "#domain/Signals"
import type { AsyncResult } from "effect/reactivity"
import { count, fetchErrorLabel, indicatorTone, type Tone, uptimeLabel } from "./format.ts"

export type ClaimTone = Tone | "error" | "loading"

// One provider at a glance, as plain data any host can draw: what its page
// claims, what our probes see, and whether the two disagree.
export interface ProviderSummary {
  readonly provider: Provider
  readonly claim: { readonly tone: ClaimTone; readonly text: string; readonly failed: boolean }
  readonly incidents: string | undefined
  // `undefined` when the provider has no probe URL.
  readonly probes:
    | {
      readonly recent: ReadonlyArray<ProbeResult>
      readonly uptime: string
      // The latest probe got an answer but not its status.
      readonly hidden: boolean
    }
    | undefined
  readonly silent: boolean
}

type Result<A> = AsyncResult.AsyncResult<A, unknown> | undefined

const valueOf = <A>(result: Result<A>): A | undefined => result?._tag === "Success" ? result.value : undefined

export const summarize = (
  provider: Provider,
  reportedResult: Result<ReportedTimeline>,
  observedResult: Result<ObservedStatus>
): ProviderSummary => {
  const reported = valueOf(reportedResult)
  const observed = valueOf(observedResult)
  const report = reported === undefined ? undefined : latestReport(reported)
  return {
    provider,
    claim: reportedResult?._tag === "Failure"
      ? { tone: "error", text: "Something went wrong", failed: true }
      : report === undefined
      ? { tone: "loading", text: "Loading…", failed: false }
      : report._tag === "ReportFailed"
      ? { tone: "error", text: fetchErrorLabel(report.error, "status page"), failed: true }
      : { tone: indicatorTone(report.status.indicator), text: report.status.description, failed: false },
    incidents: report?._tag === "Reported"
      ? report.status.incidents.length === 0 ? "No incidents" : count(report.status.incidents.length, "incident")
      : undefined,
    probes: provider.probeUrl === undefined
      ? undefined
      : observed === undefined
      ? { recent: [], uptime: uptimeLabel(undefined), hidden: false }
      : {
        recent: observed.probes,
        uptime: uptimeLabel(uptime(observed), hidesStatus(observed)),
        hidden: latestProbe(observed)?._tag === "ProbeReachable"
      },
    silent: reported !== undefined && observed !== undefined && isSilentOutage(reported, observed)
  }
}

// The one-word answer for a provider, the way the sidebar and the scoreboard
// count it. A silent outage outranks whatever the page claims.
export type Verdict = "silent" | "operational" | "degraded" | "outage" | "maintenance" | "unreachable" | "loading"

export const verdictOf = (summary: ProviderSummary): Verdict => {
  if (summary.silent) return "silent"
  switch (summary.claim.tone) {
    case "ok":
      return "operational"
    case "minor":
      return "degraded"
    case "major":
    case "critical":
      return "outage"
    case "maintenance":
      return "maintenance"
    case "error":
      return "unreachable"
    case "loading":
      return "loading"
  }
}

export const verdictLabels = {
  silent: "silent outage",
  operational: "operational",
  degraded: "degraded",
  outage: "outage",
  maintenance: "maintenance",
  unreachable: "unreachable",
  loading: "checking…"
} satisfies Record<Verdict, string>
