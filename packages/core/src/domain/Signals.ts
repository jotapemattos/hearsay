import type { ObservedStatus, ProbeResult, ReportedTimeline, ReportSample } from "./Observation.ts"
import { DateTime, Match } from "effect"

// Pure readings of the timelines. Views, the silent-outage strip and tests
// all derive what they show from these, never from a copy in a Model.

export const latestReport = (timeline: ReportedTimeline): ReportSample | undefined => timeline.samples.at(-1)

export const latestProbe = (observed: ObservedStatus): ProbeResult | undefined => observed.probes.at(-1)

// Share of probes that didn't fail, from 0 to 1, or undefined with no probes
// yet. With hidden statuses among them it's the most it could be: see
// `hidesStatus`.
export const uptime = (observed: ObservedStatus): number | undefined =>
  observed.probes.length === 0
    ? undefined
    : observed.probes.filter((probe) => probe._tag !== "ProbeFailed").length / observed.probes.length

// Whether any probe got an answer whose status we couldn't read.
export const hidesStatus = (observed: ObservedStatus): boolean =>
  observed.probes.some((probe) => probe._tag === "ProbeReachable")

// Latency per probe, oldest first; a failed probe has none.
export const latencies = (observed: ObservedStatus): ReadonlyArray<number | undefined> =>
  observed.probes.map((probe) => (probe._tag === "ProbeFailed" ? undefined : probe.latencyMillis))

// A silent outage: the vendor's page answers and claims all is well, but
// our own recent probes mostly fail. Looked at over the last `window`
// probes, once at least `minimumProbes` of them exist. An answer with a
// hidden status isn't a failure: we can't accuse a vendor on a guess.
export const silentOutage = {
  window: 5,
  minimumProbes: 3,
  failureThreshold: 0.6
}

// Probes only count from the last time we failed to read the status page
// too: a probe that failed while we couldn't reach anything says more about
// our connection than about the vendor, and would flag every provider the
// moment the network came back.
export const isSilentOutage = (reported: ReportedTimeline, observed: ObservedStatus): boolean => {
  const report = latestReport(reported)
  const lastUnreachable = reported.samples.findLast((sample) => sample._tag === "ReportFailed")
  const recent = observed.probes
    .filter((probe) => lastUnreachable === undefined || DateTime.isGreaterThan(probe.at, lastUnreachable.at))
    .slice(-silentOutage.window)
  if (report?._tag !== "Reported" || report.status.indicator !== "none") return false
  if (recent.length < silentOutage.minimumProbes) return false
  const failed = recent.filter((probe) => probe._tag === "ProbeFailed").length
  return failed / recent.length >= silentOutage.failureThreshold
}

// "Is it me?": every status page we read last failed to connect at all. One
// vendor being down doesn't do that; our own network being down does.
export const looksLikeItsMe = (reports: ReadonlyArray<ReportSample | undefined>): boolean =>
  reports.length > 0 &&
  reports.every((report) => report?._tag === "ReportFailed" && report.error._tag === "NetworkError")

// The median latency of the probes that got an answer, the "p50" beside each row.
export const medianLatency = (observed: ObservedStatus): number | undefined => {
  const sorted = latencies(observed).filter((latency) => latency !== undefined).toSorted((a, b) => a - b)
  if (sorted.length === 0) return undefined
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1]! + sorted[middle]!) / 2
}

// A probe that answers, but slower than this, counts as slow.
export const slowLatencyMillis = 1000

// How one probe went, in a word, for whatever draws it. A hidden status
// outranks slowness: it's the bigger caveat, and the latency is still shown.
export type ProbeTone = "ok" | "slow" | "reachable" | "failed"

export const probeTone = (probe: ProbeResult): ProbeTone =>
  Match.valueTags(probe, {
    ProbeOk: ({ latencyMillis }): ProbeTone => latencyMillis > slowLatencyMillis ? "slow" : "ok",
    ProbeReachable: (): ProbeTone => "reachable",
    ProbeFailed: (): ProbeTone => "failed"
  })

// What the status page was claiming when each probe ran: its latest read at
// or before that moment. Lining the claims up with the probes lets both
// timelines share one clock, though the page is read less often than the
// service is probed. Both start together, and the first probe usually lands
// a moment before the first read, so probes before it take the first read;
// with no read yet, a probe has no claim.
export const claimsAtProbes = (
  reported: ReportedTimeline,
  observed: ObservedStatus
): ReadonlyArray<ReportSample | undefined> =>
  observed.probes.map((probe) =>
    reported.samples.findLast((sample) => !DateTime.isGreaterThan(sample.at, probe.at)) ?? reported.samples[0]
  )
