import { Effect, Layer, Schema } from "effect"
import { defaultProviders, ProviderStore } from "../providers/services/ProviderStore.ts"
import { StatusSource } from "../status/services/StatusSource.ts"
import { worstCaseAnswers, worstCaseProviders } from "./worstCase.ts"

// Which data the dashboard shows. "live" is the real thing; the others exist
// to look at states that are hard to reach on purpose.
export const Dataset = Schema.Literals(["live", "first-run", "worst-case"])
export type Dataset = typeof Dataset.Type

// The Layers behind a dataset: where the providers come from and where their
// status comes from. The components are the same for all three.
export const datasetLayer = (dataset: Dataset) => {
  switch (dataset) {
    case "live":
      return Layer.merge(
        Layer.unwrap(Effect.map(defaultProviders, ProviderStore.layerMemory)),
        StatusSource.layerLive
      )
    case "first-run":
      return Layer.merge(ProviderStore.layerMemory([]), StatusSource.layerLive)
    case "worst-case":
      return Layer.merge(
        ProviderStore.layerMemory(worstCaseProviders),
        StatusSource.layerFixture(worstCaseAnswers)
      )
  }
}
