import { FetchError } from "#domain/FetchError"
import { Effect, Schema } from "effect"
import { Query } from "effect/ui"
import { ProbeAnswer, Prober } from "../probes/services/Prober.ts"

// A probe address tried once, before it's saved, with the same request its
// probes will make. Cached per address like `InspectStatusPage`, and apart
// from `WatchProbes`: a check is no sample of a provider on the list.
export class CheckProbeAddress extends Query.Service<CheckProbeAddress>()(
  "providers/CheckProbeAddress",
  {
    args: { probeUrl: Schema.String },
    success: ProbeAnswer,
    error: FetchError,
    staleTime: "1 minute"
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const prober = yield* Prober
      return ({ probeUrl }) => prober.probe(probeUrl)
    })
  )
}
