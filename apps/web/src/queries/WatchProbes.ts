import type { FetchError } from "#domain/FetchError"
import { ObservedStatus, type ProbeResult } from "#domain/Observation"
import { DateTime, Effect, Schedule, Schema, Stream } from "effect"
import { Query } from "effect/ui"
import { Prober } from "../probes/services/Prober.ts"
import { Timelines } from "../timelines/services/Timelines.ts"

// How often a provider is probed while someone watches it.
export const probeEvery = Schedule.spaced("30 seconds")

export const toProbeResult = (probe: Effect.Effect<number, FetchError>): Effect.Effect<ProbeResult> =>
  Effect.gen(function*() {
    const result = yield* Effect.result(probe)
    const at = yield* DateTime.now
    return result._tag === "Success"
      ? { _tag: "ProbeOk", at, latencyMillis: result.success }
      : { _tag: "ProbeFailed", at, error: result.failure }
  })

// What we see when we check a provider's service ourselves, polled on a
// Schedule. Same shape as `WatchReported`; see there for why it's a stream.
export class WatchProbes extends Query.StreamService<WatchProbes>()("probes/WatchProbes", {
  args: { providerId: Schema.String, url: Schema.String },
  success: ObservedStatus
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const prober = yield* Prober
      const timelines = yield* Timelines
      return ({ providerId, url }) =>
        Stream.unwrap(
          Effect.gen(function*() {
            const past = yield* timelines.probes(providerId)
            const polls = Stream.fromEffectSchedule(toProbeResult(prober.probe(url)), probeEvery).pipe(
              Stream.mapEffect((probe) => timelines.recordProbe(providerId, probe))
            )
            return past.length === 0 ? polls : Stream.concat(Stream.make(past), polls)
          })
        ).pipe(Stream.map((probes) => ({ probes })))
    })
  )
}
