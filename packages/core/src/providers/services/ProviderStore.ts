import { Provider, ProviderStoreError } from "#domain/Provider"
import { decodeProviderList, encodeProviderList } from "#domain/ProviderList"
import { Context, Effect, Exit, Layer, Ref, Schema, Semaphore } from "effect"
import { KeyValueStore } from "effect/persistence"
import defaultProvidersJson from "../defaultProviders.json" with { type: "json" }

// What the saved list reads as before anything is saved. The defaults unless
// a host says otherwise: the web app starts with nothing.
export const UnsavedProviders = Context.Reference<Effect.Effect<ReadonlyArray<Provider>>>(
  "hearsay/providers/UnsavedProviders",
  { defaultValue: () => defaultProviders }
)

// The providers the dashboard shows. Every read and write of the list goes
// through this service. The Layer decides where the list lives: in memory
// for the dev datasets, in the browser's storage for the real one.
export class ProviderStore extends Context.Service<ProviderStore, {
  readonly list: Effect.Effect<ReadonlyArray<Provider>, ProviderStoreError>
  replaceAll(providers: ReadonlyArray<Provider>): Effect.Effect<void, ProviderStoreError>
  // Adds a provider, or replaces the one with its id where it stands.
  save(provider: Provider): Effect.Effect<void, ProviderStoreError>
  remove(id: string): Effect.Effect<void, ProviderStoreError>
}>()("hearsay/providers/ProviderStore") {
  static readonly layerMemory = (initial: ReadonlyArray<Provider>) =>
    Layer.effect(
      ProviderStore,
      Effect.flatMap(Ref.make(initial), (providers) =>
        make({
          read: Ref.get(providers),
          write: (next) => Ref.set(providers, next)
        }))
    )

  // The list as a versioned JSON document (see `ProviderList`) under one
  // key of a `KeyValueStore`: `localStorage` in the browser, a file in the
  // terminal. Before anything is saved the list is `UnsavedProviders`. A
  // list saved before versions reads as it was.
  static readonly layerKeyValueStore = Layer.effect(
    ProviderStore,
    Effect.gen(function*() {
      const store = KeyValueStore.prefix(yield* KeyValueStore.KeyValueStore, "hearsay/")
      const failed = (what: string) => (error: { readonly message: string }) =>
        new ProviderStoreError({ message: `${what} ${error.message}` })
      const unsaved = yield* UnsavedProviders
      const decodeSaved = (saved: string | undefined) => saved === undefined ? unsaved : decodeProviderList(saved)
      return yield* make({
        read: store.get(key).pipe(Effect.flatMap(decodeSaved), Effect.mapError(failed("Couldn't read the saved providers."))),
        // A saved list that no longer decodes is set aside before it's
        // overwritten, so starting over or importing never loses it.
        write: (next) =>
          Effect.gen(function*() {
            const json = yield* encodeProviderList(next)
            const saved = yield* store.get(key)
            if (saved !== undefined && Exit.isFailure(yield* Effect.exit(decodeProviderList(saved)))) {
              yield* store.set(unreadableKey, saved)
            }
            yield* store.set(key, json)
          }).pipe(Effect.mapError(failed("Couldn't save the providers.")))
      })
    })
  )
}

const key = "providers"
// Where a saved list that no longer decodes is kept, under the same prefix.
const unreadableKey = "providers-unreadable"

// A save or removal reads the whole list, changes it and writes it back.
// The semaphore runs writes one at a time, so two quick saves can't lose
// each other.
const make = Effect.fnUntraced(function*(storage: {
  readonly read: Effect.Effect<ReadonlyArray<Provider>, ProviderStoreError>
  write(providers: ReadonlyArray<Provider>): Effect.Effect<void, ProviderStoreError>
}) {
  const lock = yield* Semaphore.make(1)
  const update = (f: (providers: ReadonlyArray<Provider>) => ReadonlyArray<Provider>) =>
    lock.withPermit(Effect.flatMap(storage.read, (providers) => storage.write(f(providers))))
  return ProviderStore.of({
    list: storage.read,
    // Writes without reading first, so it also recovers a list that no
    // longer decodes.
    replaceAll: (next) => lock.withPermit(storage.write(next)),
    save: (provider) =>
      update((providers) =>
        providers.some(({ id }) => id === provider.id)
          ? providers.map((existing) => existing.id === provider.id ? provider : existing)
          : [...providers, provider]
      ),
    remove: (id) => update((providers) => providers.filter((provider) => provider.id !== id))
  })
})

// The default list ships as JSON, so it's decoded like any other input. A
// JSON file we wrote that doesn't decode is a bug, so it fails as a defect.
export const defaultProviders: Effect.Effect<ReadonlyArray<Provider>> = Schema
  .decodeUnknownEffect(Schema.Array(Provider))(defaultProvidersJson)
  .pipe(Effect.orDie)
