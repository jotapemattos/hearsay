import type { Provider } from "#domain/Provider"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { KeyValueStore } from "effect/persistence"
import { ProviderStore } from "./ProviderStore.ts"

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

  it.effect("writes JSON under one prefixed key", () =>
    Effect.gen(function*() {
      yield* (yield* ProviderStore).replaceAll([fly])
      const raw = yield* (yield* KeyValueStore.KeyValueStore).get("hearsay/providers")
      assert.deepStrictEqual(JSON.parse(raw ?? "null"), [fly])
    }))

  it.effect("fails with ProviderStoreError on a list that no longer decodes, and recovers by replacing it", () =>
    Effect.gen(function*() {
      const store = yield* ProviderStore
      yield* (yield* KeyValueStore.KeyValueStore).set("hearsay/providers", "{not json")
      const error = yield* Effect.flip(store.list)
      assert.strictEqual(error._tag, "ProviderStoreError")
      assert.strictEqual((yield* Effect.flip(store.save(fly)))._tag, "ProviderStoreError")
      yield* store.replaceAll([fly])
      assert.deepStrictEqual(yield* ids, ["fly-io"])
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
