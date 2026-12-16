import { Provider, ProvidersTag, ProviderStoreError } from "#domain/Provider"
import { Effect, Schema } from "effect"
import { Query } from "effect/ui"
import { ProviderStore } from "../providers/services/ProviderStore.ts"

// The providers to show, in order. Tagged with `ProvidersTag`, so a Command
// that changes the list refetches it.
export class ListProviders extends Query.Service<ListProviders>()(
  "providers/ListProviders",
  {
    success: Schema.Array(Provider),
    error: ProviderStoreError,
    staleTime: "Infinity",
    tags: [ProvidersTag]
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const store = yield* ProviderStore
      return () => store.list
    })
  )
}
