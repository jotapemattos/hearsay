import type { Provider } from "#domain/Provider"
import { providerListFormat } from "#domain/ProviderList"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { KeyValueStore } from "effect/persistence"
import { ProviderStore, UnsavedProviders } from "./ProviderStore.ts"

const fly: Provider = {
  id: "fly-io",
  name: "Fly.io",
  group: "side projects",
  kind: "statuspage",
  statusUrl: "https://status.flyio.net"
}

// `layerMemory` stands in for `localStorage`. The test keeps the
// `KeyValueStore` in context to corrupt it or to read what was written.
const StoreTest = ProviderStore.layerKeyValueStore.pipe(Layer.provideMerge(KeyValueStore.layerMemory))

const ids = ProviderStore.use((store) => Effect.map(store.list, (list) => list.map(({ id }) => id)))

const EmptyStartTest = ProviderStore.layerKeyValueStore.pipe(
  Layer.provide(Layer.succeed(UnsavedProviders, Effect.succeed([]))),
  Layer.provideMerge(KeyValueStore.layerMemory)
)

layer(EmptyStartTest, { buildPerTest: true })("ProviderStore.layerKeyValueStore with nothing unsaved", (it) => {
  it.effect("starts empty, and reads a saved list as usual", () =>
    Effect.gen(function*() {
      assert.deepStrictEqual(yield* ids, [])
      yield* (yield* ProviderStore).save(fly)
      assert.deepStrictEqual(yield* ids, ["fly-io"])
    }))
})

layer(StoreTest, { buildPerTest: true })("ProviderStore.layerKeyValueStore", (it) => {
  it.effect("starts from the defaults before anything is saved", () =>
    Effect.gen(function*() {
      assert.deepStrictEqual(yield* ids, ["github", "npm", "vercel", "cloudflare", "netlify", "openai", "claude"])
    }))

  it.effect("adds at the end, replaces in place and removes", () =>
    Effect.gen(function*() {
      const store = yield* ProviderStore
      yield* store.save(fly)
      yield* store.save({ ...fly, id: "github", name: "GitHub Enterprise" })
      yield* store.remove("npm")
      const list = yield* store.list
      assert.deepStrictEqual(list.map(({ id }) => id), ["github", "vercel", "cloudflare", "netlify", "openai", "claude", "fly-io"])
      assert.strictEqual(list[0]?.name, "GitHub Enterprise")
    }))

  it.effect("writes a versioned JSON document under one prefixed key", () =>
    Effect.gen(function*() {
      yield* (yield* ProviderStore).replaceAll([fly])
      const raw = yield* (yield* KeyValueStore.KeyValueStore).get("hearsay/providers")
      assert.deepStrictEqual(JSON.parse(raw ?? "null"), { format: providerListFormat, version: 1, providers: [fly] })
    }))

  it.effect("reads a list saved before versions, and writes it back as the current version", () =>
    Effect.gen(function*() {
      const kv = yield* KeyValueStore.KeyValueStore
      yield* kv.set("hearsay/providers", JSON.stringify([fly]))
      assert.deepStrictEqual(yield* ids, ["fly-io"])
      yield* (yield* ProviderStore).save({ ...fly, id: "fly-2" })
      assert.deepStrictEqual(JSON.parse((yield* kv.get("hearsay/providers")) ?? "null").version, 1)
      assert.deepStrictEqual(yield* ids, ["fly-io", "fly-2"])
      assert.isUndefined(yield* kv.get("hearsay/providers-unreadable"))
    }))

  it.effect("moves a saved list off retired probe addresses, and writes the new ones on the next save", () =>
    Effect.gen(function*() {
      const kv = yield* KeyValueStore.KeyValueStore
      const own = { ...fly, probeUrl: "https://fly.example/health" }
      const old = { ...fly, id: "github", probeUrl: "https://api.github.com" }
      yield* kv.set("hearsay/providers", JSON.stringify({ format: providerListFormat, version: 1, providers: [old, own] }))
      const moved = [{ ...old, probeUrl: "https://api.github.com/rate_limit" }, own]
      const store = yield* ProviderStore
      assert.deepStrictEqual(yield* store.list, moved)
      yield* store.save(own)
      assert.deepStrictEqual(JSON.parse((yield* kv.get("hearsay/providers")) ?? "null").providers, moved)
    }))

  it.effect("fails with ProviderStoreError on a list that no longer decodes, and recovers by replacing it", () =>
    Effect.gen(function*() {
      const store = yield* ProviderStore
      yield* (yield* KeyValueStore.KeyValueStore).set("hearsay/providers", "{not json")
      const error = yield* Effect.flip(store.list)
      assert.strictEqual(error._tag, "ProviderStoreError")
      assert.strictEqual(error.message, "Couldn't read the saved providers. It isn't JSON.")
      assert.strictEqual((yield* Effect.flip(store.save(fly)))._tag, "ProviderStoreError")
      yield* store.replaceAll([fly])
      assert.deepStrictEqual(yield* ids, ["fly-io"])
    }))

  it.effect("keeps an unreadable list aside before writing over it", () =>
    Effect.gen(function*() {
      const kv = yield* KeyValueStore.KeyValueStore
      const newer = JSON.stringify({ format: providerListFormat, version: 2, providers: [] })
      yield* kv.set("hearsay/providers", newer)
      const store = yield* ProviderStore
      assert.strictEqual(
        (yield* Effect.flip(store.list)).message,
        "Couldn't read the saved providers. It was saved by a newer version of hearsay."
      )
      yield* store.replaceAll([fly])
      assert.strictEqual(yield* kv.get("hearsay/providers-unreadable"), newer)
      // A later write over a readable list leaves the copy alone.
      yield* store.replaceAll([])
      assert.strictEqual(yield* kv.get("hearsay/providers-unreadable"), newer)
    }))

  it.effect("refuses to save a list with two providers under one id", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip((yield* ProviderStore).replaceAll([fly, fly]))
      assert.strictEqual(error._tag, "ProviderStoreError")
      assert.include(error.message, "Couldn't save the providers.")
    }))
})

// A storage whose every write gives other fibers a turn first, as a real
// async store would. Without the store's lock, concurrent saves interleave
// between reading the list and writing it back, and the last write wins.
const YieldingKeyValueStore = Layer.sync(KeyValueStore.KeyValueStore, () => {
  const entries = new Map<string, string>()
  return KeyValueStore.makeStringOnly({
    get: (key) => Effect.sync(() => entries.get(key)),
    set: (key, value) => Effect.andThen(Effect.yieldNow, Effect.sync(() => void entries.set(key, value))),
    remove: (key) => Effect.sync(() => void entries.delete(key)),
    clear: Effect.sync(() => entries.clear()),
    size: Effect.sync(() => entries.size),
    keys: Effect.sync(() => [...entries.keys()])
  })
})

describe("ProviderStore", () => {
  layer(ProviderStore.layerKeyValueStore.pipe(Layer.provide(YieldingKeyValueStore)))("concurrent saves", (it) => {
    it.effect("never lose each other", () =>
      Effect.gen(function*() {
        const store = yield* ProviderStore
        yield* store.replaceAll([])
        yield* Effect.forEach(
          Array.from({ length: 20 }, (_, i) => ({ ...fly, id: `p${i}` })),
          store.save,
          { concurrency: "unbounded" }
        )
        assert.strictEqual((yield* store.list).length, 20)
      }))
  })
})
