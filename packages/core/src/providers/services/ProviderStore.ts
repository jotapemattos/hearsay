import { Provider, ProviderStoreError } from "#domain/Provider"
import { Context, Effect, Layer, Option, Ref, Schema, Semaphore } from "effect"
import { KeyValueStore } from "effect/persistence"
import defaultProvidersJson from "../defaultProviders.json" with { type: "json" }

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

  // The list as JSON under one key of a `KeyValueStore`, which `main.ts`
  // backs with `localStorage`. Before anything is saved the list is the
  // defaults, so a first visit isn't empty.
  static readonly layerKeyValueStore = Layer.effect(
    ProviderStore,
    Effect.gen(function*() {
      const store = KeyValueStore.toSchemaStore(
        KeyValueStore.prefix(yield* KeyValueStore.KeyValueStore, "hearsay/"),
        Schema.Array(Provider)
      )
      const failed = (action: string) => (error: KeyValueStore.KeyValueStoreError | Schema.SchemaError) =>
        new ProviderStoreError({ message: `Couldn't ${action} the saved providers: ${error.message}` })
      return yield* make({
        read: store.get(key).pipe(
          Effect.flatMap(Option.match({ onNone: () => defaultProviders, onSome: Effect.succeed })),
          Effect.mapError(failed("read"))
        ),
        write: (next) => store.set(key, next).pipe(Effect.mapError(failed("save")))
      })
    })
  )
}

const key = "providers"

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
