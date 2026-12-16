import { Provider } from "#domain/Provider"
import { Context, Effect, Layer, Ref, Schema } from "effect"
import defaultProvidersJson from "../defaultProviders.json" with { type: "json" }

// The providers the dashboard shows. Every read and write of the list goes
// through this service, so milestone 4 only swaps the in-memory Layer for a
// persisted one.
export class ProviderStore extends Context.Service<ProviderStore, {
  readonly list: Effect.Effect<ReadonlyArray<Provider>>
  replaceAll(providers: ReadonlyArray<Provider>): Effect.Effect<void>
}>()("hearsay/providers/ProviderStore") {
  // The list lives in a `Ref`, so every reader of one Layer instance sees
  // the same providers.
  static readonly layerMemory = (initial: ReadonlyArray<Provider>) =>
    Layer.effect(
      ProviderStore,
      Effect.gen(function*() {
        const providers = yield* Ref.make(initial)
        return ProviderStore.of({
          list: Ref.get(providers),
          replaceAll: (next) => Ref.set(providers, next)
        })
      })
    )
}

// The default list ships as JSON, so it's decoded like any other input. A
// JSON file we wrote that doesn't decode is a bug, so it fails as a defect.
export const defaultProviders: Effect.Effect<ReadonlyArray<Provider>> = Schema
  .decodeUnknownEffect(Schema.Array(Provider))(defaultProvidersJson)
  .pipe(Effect.orDie)
