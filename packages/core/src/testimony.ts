import type { FetchError } from "#domain/FetchError"
import type { ObservedStatus } from "#domain/Observation"
import type { ReportedStatus } from "#domain/ReportedStatus"
import { DateTime } from "effect"
import { count, integerOrMissing, isAffected, latencyLabel } from "./format.ts"
import { medianLatency, silentOutage, slowLatencyMillis } from "#domain/Signals"
import { type ProviderSummary, type Verdict, verdictOf } from "./summary.ts"

// The dashboard's words: the claim and the evidence set side by side, and
// one sentence that answers "is it me, or is it them?". Pure, so any host
// can print them and tests can read them.

const names = new Intl.ListFormat("en", { style: "long", type: "conjunction" })
const shortTime = new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })

// "18:22", for "since" tags.
export const shortTimeLabel = (at: DateTime.Utc): string => shortTime.format(DateTime.toDate(at))

// What the status page says, quoted: its headline, then its components and
// incidents when it lists them.
export const theySay = (status: ReportedStatus): string => {
  const healthy = status.components.filter((component) => !isAffected(component.status)).length
  const details = [
    status.components.length > 0 && `${integerOrMissing(healthy)} of ${integerOrMissing(status.components.length)} components healthy`,
    status.incidents.length === 0 ? "no active incidents" : count(status.incidents.length, "active incident")
  ].filter((detail) => detail !== false).join(", ")
  return `${status.description.replace(/\.$/, "")}. ${details.charAt(0).toUpperCase()}${details.slice(1)}.`
}

const errorName = (error: FetchError): string => error._tag === "HttpError" ? `HttpError ${error.status}` : error._tag

// What our probes saw: `lead` is how many failed, shown in bold; `detail` is
// how they failed and how slow the rest were.
export interface Evidence {
  readonly lead: string
  readonly detail: string
}

export const weSee = (observed: ObservedStatus): Evidence => {
  const failures = observed.probes.flatMap((probe) => probe._tag === "ProbeFailed" ? [errorName(probe.error)] : [])
  const tally = new Map<string, number>()
  for (const name of failures) tally.set(name, (tally.get(name) ?? 0) + 1)
  const kinds = [...tally].toSorted(([, a], [, b]) => b - a).map(([name, n]) => `${name} ×${n}`)
  const median = medianLatency(observed)
  const slow = observed.probes.filter((probe) => probe._tag === "ProbeOk" && probe.latencyMillis > slowLatencyMillis)
    .length
  const detail = [
    kinds.length > 0 ? `${kinds.join(", ")}.` : "",
    slow > 0 ? `${integerOrMissing(slow)} slower than ${latencyLabel(slowLatencyMillis)}.` : "",
    median === undefined ? "" : `p50 ${latencyLabel(median)}.`
  ].filter((part) => part !== "").join(" ")
  return {
    lead: failures.length > 0
      ? `${failures.length} of the last ${count(observed.probes.length, "check")} failed.`
      : observed.probes.length === 1
      ? "The one check so far passed."
      : `All ${observed.probes.length} recent checks passed.`,
    detail
  }
}

// When the silent outage started: the first failure in the window that
// raised it.
export const outageSince = (observed: ObservedStatus): DateTime.Utc | undefined =>
  observed.probes.slice(-silentOutage.window).find((probe) => probe._tag === "ProbeFailed")?.at

const admitting: ReadonlyArray<Verdict> = ["degraded", "outage", "maintenance"]

// The answer under the headline.
export const headline = (summaries: ReadonlyArray<ProviderSummary>, itsMe: boolean): string => {
  if (itsMe) return "Probably you. Not one status page could be reached, so check your connection first."
  const verdicts = summaries.map((summary) => ({ name: summary.provider.name, verdict: verdictOf(summary) }))
  const of = (wanted: ReadonlyArray<Verdict>) =>
    verdicts.filter(({ verdict }) => wanted.includes(verdict)).map(({ name }) => name)
  const loading = of(["loading"])
  if (loading.length === summaries.length) return `Asking ${count(summaries.length, "service")} how they're doing…`
  const fine = of(["operational"]).length
  const admits = of(admitting)
  const quiet = of(["silent"])
  const unreachable = of(["unreachable"])
  if (admits.length === 0 && quiet.length === 0 && unreachable.length === 0) {
    return fine === summaries.length
      ? "Neither. Every service says it's fine, and our probes agree."
      : `So far, neither. ${fine} of ${summaries.length} services check out.`
  }
  // Up to two names read well in a sentence; past that, a count does.
  const who = (list: ReadonlyArray<string>) => list.length <= 2 ? names.format(list) : count(list.length, "service")
  const clauses = [
    admits.length > 0 && `${who(admits)} ${admits.length === 1 ? "admits a problem" : "admit problems"}`,
    unreachable.length > 0 && `${who(unreachable)} won't answer`,
    quiet.length > 0 &&
      `${who(quiet)} ${quiet.length === 1 ? "is keeping quiet about one" : "are keeping quiet about theirs"}`
  ].filter((clause) => clause !== false)
  return `Them, mostly. ${fine} of ${count(summaries.length, "service")} ${fine === 1 ? "is" : "are"} fine, ${
    names.format(clauses)
  }.`
}
