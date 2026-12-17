import type { ObservedStatus, ReportedTimeline } from "#domain/Observation"
import type { Provider } from "#domain/Provider"
import { isSilentOutage, latencies, latestReport, uptime } from "#domain/Signals"
import type { AsyncResult } from "effect/reactivity"
import { count, fetchErrorLabel, indicatorTone, type Tone } from "./format.ts"

export type ClaimTone = Tone | "error" | "loading"

// One provider at a glance, as plain data any host can draw: what its page
// claims, what our probes see, and whether the two disagree.
export interface ProviderSummary {
  readonly provider: Provider
  readonly claim: { readonly tone: ClaimTone; readonly text: string; readonly failed: boolean }
  readonly incidents: string | undefined
  // `undefined` when the provider has no probe URL.
  readonly probes:
    | { readonly latencies: ReadonlyArray<number | undefined>; readonly uptime: number | undefined }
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
      : { latencies: observed === undefined ? [] : latencies(observed), uptime: observed === undefined ? undefined : uptime(observed) },
    silent: reported !== undefined && observed !== undefined && isSilentOutage(reported, observed)
  }
}
