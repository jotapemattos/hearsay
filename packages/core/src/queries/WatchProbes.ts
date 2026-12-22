import type { FetchError } from "#domain/FetchError"
import { ObservedStatus, type ProbeResult, withLastRead } from "#domain/Observation"
import { DateTime, Duration, Effect, Schedule, Schema, Stream } from "effect"
import { Query } from "effect/ui"
import { ProbeAnswer, Prober } from "../probes/services/Prober.ts"
import { Timelines } from "../timelines/services/Timelines.ts"

// How often a provider is probed while someone watches it.
export const probeInterval = Duration.seconds(30)
export const probeEvery = Schedule.spaced(probeInterval)

export const toProbeResult = (probe: Effect.Effect<ProbeAnswer, FetchError>): Effect.Effect<ProbeResult> =>
  Effect.gen(function*() {
    const result = yield* Effect.result(probe)
    const at = yield* DateTime.now
    return result._tag === "Success"
      ? ProbeAnswer.$match(result.success, {
        Read: ({ latencyMillis, status }) => ({ _tag: "ProbeOk" as const, at, latencyMillis, status }),
        Hidden: ({ latencyMillis }) => ({ _tag: "ProbeReachable" as const, at, latencyMillis })
      })
      : { _tag: "ProbeFailed", at, error: result.failure }
  })

// What we see when we check a provider's service ourselves, polled on a
// Schedule, and kept by URL. Same shape as `WatchReported`; see there for
// why it's a stream.
export class WatchProbes extends Query.StreamService<WatchProbes>()("probes/WatchProbes", {
  args: { url: Schema.String },
  success: ObservedStatus
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const prober = yield* Prober
      const timelines = yield* Timelines
      return ({ url }) =>
        Stream.unwrap(
          Effect.gen(function*() {
            const past = yield* timelines.probes(url)
            const polls = Stream.fromEffectSchedule(toProbeResult(prober.probe(url)), probeEvery).pipe(
              Stream.mapEffect((probe) =>
                Effect.flatMap(timelines.probes(url), (past) => timelines.recordProbe(url, withLastRead(past, probe)))
              )
            )
            return past.length === 0 ? polls : Stream.concat(Stream.make(past), polls)
          })
        ).pipe(Stream.map((probes) => ({ probes })))
    })
  )
}
