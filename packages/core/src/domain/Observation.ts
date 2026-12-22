import { type DateTime, Schema } from "effect"
import { FetchError } from "./FetchError.ts"
import { ReportedStatus } from "./ReportedStatus.ts"

// Everything hearsay records over time. Each poll leaves one sample, failed
// polls included: a failure is a fact about that moment, not the end of the
// timeline. Samples are kept oldest first, at most `timelineLength` of them.

export const timelineLength = 20

// One check of a provider's own service, made from where hearsay runs. We
// read its status, and it wasn't a server error.
export const ProbeOk = Schema.TaggedStruct("ProbeOk", {
  at: Schema.DateTimeUtcFromString,
  latencyMillis: Schema.Number,
  status: Schema.Number
})
// Something answered, but the browser wouldn't say with what status: it may
// have been an error.
export const ProbeReachable = Schema.TaggedStruct("ProbeReachable", {
  at: Schema.DateTimeUtcFromString,
  latencyMillis: Schema.Number,
  // When the address last let us read its status, if it ever did. Kept on
  // the sample, so it outlives the samples it came from.
  lastReadAt: Schema.optionalKey(Schema.DateTimeUtcFromString)
})
export const ProbeFailed = Schema.TaggedStruct("ProbeFailed", {
  at: Schema.DateTimeUtcFromString,
  error: FetchError
})
export const ProbeResult = Schema.Union([ProbeOk, ProbeReachable, ProbeFailed])
export type ProbeResult = typeof ProbeResult.Type

// What we see: the provider's recent probe results.
export const ObservedStatus = Schema.Struct({ probes: Schema.Array(ProbeResult) })
export type ObservedStatus = typeof ObservedStatus.Type

// One read of a provider's status page.
export const Reported = Schema.TaggedStruct("Reported", {
  at: Schema.DateTimeUtcFromString,
  status: ReportedStatus
})
export const ReportFailed = Schema.TaggedStruct("ReportFailed", {
  at: Schema.DateTimeUtcFromString,
  error: FetchError
})
export const ReportSample = Schema.Union([Reported, ReportFailed])
export type ReportSample = typeof ReportSample.Type

// What they say: the provider's recent status page reads.
export const ReportedTimeline = Schema.Struct({ samples: Schema.Array(ReportSample) })
export type ReportedTimeline = typeof ReportedTimeline.Type

// When these probes last read a status. An HTTP error is a status too.
const lastReadAt = (probes: ReadonlyArray<ProbeResult>): DateTime.Utc | undefined => {
  const probe = probes.findLast((probe) => probe._tag !== "ProbeFailed" || probe.error._tag === "HttpError")
  return probe?._tag === "ProbeReachable" ? probe.lastReadAt : probe?.at
}

// A new probe, told when its address was last readable.
export const withLastRead = (past: ReadonlyArray<ProbeResult>, probe: ProbeResult): ProbeResult => {
  if (probe._tag !== "ProbeReachable") return probe
  const last = lastReadAt(past)
  return last === undefined ? probe : { ...probe, lastReadAt: last }
}

// Appends a sample and drops the oldest beyond the limit: a ring buffer kept
// as an immutable array, so the Model and query results stay plain data.
export const appendBounded = <A>(samples: ReadonlyArray<A>, sample: A): ReadonlyArray<A> =>
  [...samples, sample].slice(-timelineLength)
