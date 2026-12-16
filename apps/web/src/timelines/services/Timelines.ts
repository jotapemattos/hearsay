import { appendBounded, type ProbeResult, type ReportSample } from "#domain/Observation"
import { Context, Effect, Layer, Ref } from "effect"

export interface Seed {
  readonly reported?: ReadonlyMap<string, ReadonlyArray<ReportSample>>
  readonly probes?: ReadonlyMap<string, ReadonlyArray<ProbeResult>>
}

// Recent samples of each status page and probe target, by URL. The polling streams write
// here and start from here, so a restarted stream (Retry, or one reopened
// after nobody watched it for a while) continues the timeline instead of
// starting an empty one.
export class Timelines extends Context.Service<Timelines, {
  reported(id: string): Effect.Effect<ReadonlyArray<ReportSample>>
  recordReported(id: string, sample: ReportSample): Effect.Effect<ReadonlyArray<ReportSample>>
  probes(id: string): Effect.Effect<ReadonlyArray<ProbeResult>>
  recordProbe(id: string, probe: ProbeResult): Effect.Effect<ReadonlyArray<ProbeResult>>
}>()("hearsay/timelines/Timelines") {
  static readonly layerMemory = (seed: Seed = {}) =>
    Layer.effect(
      Timelines,
      Effect.gen(function*() {
        const reported = yield* Ref.make(new Map(seed.reported))
        const probes = yield* Ref.make(new Map(seed.probes))

        // `Ref.modify` reads and writes in one step, so two polls of one
        // provider can't lose each other's sample.
        const record = <A>(ref: Ref.Ref<Map<string, ReadonlyArray<A>>>, id: string, sample: A) =>
          Ref.modify(ref, (byId) => {
            const next = appendBounded(byId.get(id) ?? [], sample)
            return [next, new Map(byId).set(id, next)] as const
          })

        const read = <A>(ref: Ref.Ref<Map<string, ReadonlyArray<A>>>, id: string) =>
          Effect.map(Ref.get(ref), (byId) => byId.get(id) ?? [])

        return Timelines.of({
          reported: (id) => read(reported, id),
          recordReported: (id, sample) => record(reported, id, sample),
          probes: (id) => read(probes, id),
          recordProbe: (id, probe) => record(probes, id, probe)
        })
      })
    )
}
