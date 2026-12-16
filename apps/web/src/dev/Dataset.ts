import { Effect, Layer, Schema } from "effect"
import { defaultProviders, ProviderStore } from "../providers/services/ProviderStore.ts"
import { Prober } from "../probes/services/Prober.ts"
import { StatusSource } from "../status/services/StatusSource.ts"
import { Timelines } from "../timelines/services/Timelines.ts"
import { worstCaseAnswers, worstCaseProbeAnswers, worstCaseProviders, worstCaseSeed } from "./worstCase.ts"

// Which data the dashboard shows. "live" is the real thing; the others exist
// to look at states that are hard to reach on purpose.
export const Dataset = Schema.Literals(["live", "first-run", "worst-case"])
export type Dataset = typeof Dataset.Type

// The Layers behind a dataset: where the providers come from, where their
// claimed status comes from, how they're probed, and the timelines so far.
// The components are the same for all three.
export const datasetLayer = (dataset: Dataset) => {
  switch (dataset) {
    case "live":
      return Layer.mergeAll(
        Layer.unwrap(Effect.map(defaultProviders, ProviderStore.layerMemory)),
        StatusSource.layerLive,
        Prober.layerBrowser,
        Timelines.layerMemory()
      )
    case "first-run":
      return Layer.mergeAll(
        ProviderStore.layerMemory([]),
        StatusSource.layerLive,
        Prober.layerBrowser,
        Timelines.layerMemory()
      )
    case "worst-case":
      return Layer.mergeAll(
        ProviderStore.layerMemory(worstCaseProviders),
        StatusSource.layerFixture(worstCaseAnswers),
        Prober.layerFixture(worstCaseProbeAnswers),
        Timelines.layerMemory(worstCaseSeed)
      )
  }
}
