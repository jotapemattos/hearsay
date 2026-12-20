import type { FetchError } from "#domain/FetchError"
import { ReportedTimeline, type ReportSample } from "#domain/Observation"
import { StatusPage } from "#domain/Provider"
import type { ReportedStatus } from "#domain/ReportedStatus"
import { DateTime, Duration, Effect, Schedule, Stream } from "effect"
import { Query } from "effect/ui"
import { StatusSource } from "../status/services/StatusSource.ts"
import { Timelines } from "../timelines/services/Timelines.ts"

// How often a status page is read while someone watches it.
export const reportedInterval = Duration.minutes(1)
export const reportedEvery = Schedule.spaced(reportedInterval)

// Turns one read into a sample. The read's failure becomes data, so the
// stream never fails: a typed stream failure would close it for good.
export const toReportSample = (
  read: Effect.Effect<ReportedStatus, FetchError>
): Effect.Effect<ReportSample> =>
  Effect.gen(function*() {
    const result = yield* Effect.result(read)
    const at = yield* DateTime.now
    return result._tag === "Success"
      ? { _tag: "Reported", at, status: result.success }
      : { _tag: "ReportFailed", at, error: result.failure }
  })

// What a status page has been saying, polled on a Schedule.
//
// A stream query rather than a query with `refetchInterval`: Effect UI stops
// refetch intervals while the browser is offline, and offline is exactly
// what hearsay needs to see. Every watcher of a provider (its row, its
// detail page, the silent-outage strip) shares one stream and one poll loop.
// The timeline is kept by page URL: providers sharing a page share it.
export class WatchReported extends Query.StreamService<WatchReported>()("status/WatchReported", {
  args: { page: StatusPage },
  success: ReportedTimeline
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const source = yield* StatusSource
      const timelines = yield* Timelines
      return ({ page }) =>
        Stream.unwrap(
          Effect.gen(function*() {
            const past = yield* timelines.reported(page.statusUrl)
            const polls = Stream.fromEffectSchedule(toReportSample(source.reported(page)), reportedEvery).pipe(
              Stream.mapEffect((sample) => timelines.recordReported(page.statusUrl, sample))
            )
            return past.length === 0 ? polls : Stream.concat(Stream.make(past), polls)
          })
        ).pipe(Stream.map((samples) => ({ samples })))
    })
  )
}
