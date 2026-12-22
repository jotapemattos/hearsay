import type { FetchError } from "#domain/FetchError"
import type { ObservedStatus } from "#domain/Observation"
import type { ReportedStatus } from "#domain/ReportedStatus"
import { DateTime } from "effect"
import { count, integerOrMissing, isAffected, latencyLabel } from "./format.ts"
import { hidesStatus, latencies, latestProbe, medianLatency, silentOutage, slowLatencyMillis } from "#domain/Signals"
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
// how they failed, which answers we couldn't read and how slow the rest were.
export interface Evidence {
  readonly lead: string
  readonly detail: string
}

// Answers whose status the browser hid: how many of the probes, and since
// when if the address used to be readable. Any of them may have been an
// error, so this never says they passed.
const hiddenDetail = (observed: ObservedStatus): string => {
  const total = observed.probes.length
  const hidden = observed.probes.filter((probe) => probe._tag === "ProbeReachable").length
  if (hidden === 0) return ""
  const latest = latestProbe(observed)
  const which = hidden === total
    ? "This address won't let a browser read its status, so we can't rule out errors."
    : `${hidden} hid ${hidden === 1 ? "its" : "their"} status, so we can't rule out errors.`
  return latest?._tag === "ProbeReachable" && latest.lastReadAt !== undefined
    ? `${which} The address was readable until ${shortTimeLabel(latest.lastReadAt)}.`
    : which
}

// Who to suspect while our requests aren't getting through: our own
// connection when the headline does too, otherwise the service or an
// extension. A browser reports a request its own extension blocked just as
// it does a dead service.
const suspectDetail = (observed: ObservedStatus, itsMe: boolean): string => {
  const latest = latestProbe(observed)
  if (latest?._tag !== "ProbeFailed" || latest.error._tag !== "NetworkError") return ""
  return itsMe
    ? "Probably your connection: not one status page could be reached."
    : "It may be down, or a browser extension may be blocking the request."
}

// `itsMe` is the headline's: see `looksLikeItsMe`.
export const weSee = (observed: ObservedStatus, itsMe = false): Evidence => {
  const total = observed.probes.length
  const failures = observed.probes.flatMap((probe) => probe._tag === "ProbeFailed" ? [errorName(probe.error)] : [])
  const tally = new Map<string, number>()
  for (const name of failures) tally.set(name, (tally.get(name) ?? 0) + 1)
  const kinds = [...tally].toSorted(([, a], [, b]) => b - a).map(([name, n]) => `${name} ×${n}`)
  const median = medianLatency(observed)
  const slow = latencies(observed).filter((latency) => latency !== undefined && latency > slowLatencyMillis).length
  const detail = [
    kinds.length > 0 ? `${kinds.join(", ")}.` : "",
    suspectDetail(observed, itsMe),
    hiddenDetail(observed),
    slow > 0 ? `${integerOrMissing(slow)} slower than ${latencyLabel(slowLatencyMillis)}.` : "",
    median === undefined ? "" : `p50 ${latencyLabel(median)}.`
  ].filter((part) => part !== "").join(" ")
  const outcome = hidesStatus(observed) ? "got an answer" : "passed"
  return {
    lead: failures.length > 0
      ? `${failures.length} of the last ${count(total, "check")} failed.`
      : total === 1
      ? `The one check so far ${outcome}.`
      : `All ${total} recent checks ${outcome}.`,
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
  // Up to two names read well in a sentence; past that, a count does.
  const who = (list: ReadonlyArray<string>) => list.length <= 2 ? names.format(list) : count(list.length, "service")
  if (admits.length === 0 && quiet.length === 0 && unreachable.length === 0) {
    if (fine < summaries.length) return `So far, neither. ${fine} of ${summaries.length} services check out.`
    // Our probes only agree where they could read the answer.
    const hidden = summaries.filter((summary) => summary.probes?.hidden).map((summary) => summary.provider.name)
    return hidden.length === 0
      ? "Neither. Every service says it's fine, and our probes agree."
      : `Neither, as far as we can tell. Every service says it's fine, but ${who(hidden)} ${
        hidden.length === 1 ? "hides its status" : "hide their status"
      } from our probes.`
  }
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
