import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { groupsOf, type Provider } from "./Provider.ts"
import { defaultProviders } from "../providers/services/ProviderStore.ts"
import { decodeProviderList, encodeProviderList, providerListFormat } from "./ProviderList.ts"

const github: Provider = {
  id: "github",
  name: "GitHub",
  group: "work",
  kind: "statuspage",
  statusUrl: "https://www.githubstatus.com",
  probeUrl: "https://api.github.com/rate_limit"
}
const fly: Provider = { id: "fly-io", name: "Fly.io", group: "side projects", kind: "statuspage", statusUrl: "https://status.flyio.net" }

// A current-version document around entries that may not be valid.
type Entry = Partial<Record<keyof Provider, string | number>>
const document = (providers: ReadonlyArray<Entry>) => JSON.stringify({ format: providerListFormat, version: 1, providers })

const failure = (text: string) => Effect.flip(decodeProviderList(text))

describe("ProviderList", () => {
  it.effect("encodes the current version and decodes it back", () =>
    Effect.gen(function*() {
      const json = yield* encodeProviderList([github, fly])
      assert.deepStrictEqual(JSON.parse(json), { format: providerListFormat, version: 1, providers: [github, fly] })
      assert.deepStrictEqual(yield* decodeProviderList(json), [github, fly])
    }))

  it.effect("reads a list saved before versions, as a bare array", () =>
    Effect.gen(function*() {
      assert.deepStrictEqual(yield* decodeProviderList(JSON.stringify([fly, github])), [fly, github])
    }))

  it.effect("moves probes off the defaults hearsay retired, in both shapes", () =>
    Effect.gen(function*() {
      const moves = [
        ["https://api.github.com", "https://api.github.com/rate_limit"],
        ["https://registry.npmjs.org/-/ping", "https://registry.npmjs.org/ini/latest"],
        ["https://api.vercel.com", "https://api.vercel.com/v2/user"],
        ["https://api.cloudflare.com/client/v4", "https://speed.cloudflare.com/__down?bytes=0"],
        ["https://www.cloudflare.com/cdn-cgi/trace", "https://speed.cloudflare.com/__down?bytes=0"],
        ["https://api.openai.com/v1", "https://api.openai.com/v1/models"],
        ["https://api.anthropic.com", "https://api.anthropic.com/v1/models"]
      ] as const
      const saved = moves.map(([probeUrl], i) => ({ ...fly, id: `p${i}`, probeUrl }))
      for (const text of [document(saved), JSON.stringify(saved)]) {
        const providers = yield* decodeProviderList(text)
        assert.deepStrictEqual(providers.map(({ probeUrl }) => probeUrl), moves.map(([, to]) => to))
      }
    }))

  it.effect("leaves every other probe address as it was", () =>
    Effect.gen(function*() {
      const own = [
        "https://api.github.com/",
        "https://api.github.com/zen",
        "http://api.github.com",
        "https://api.vercel.com/v9/projects",
        "https://www.cloudflare.com/cdn-cgi/trace?mine",
        "https://my-app.example/cdn-cgi/trace",
        "https://api.netlify.com/api/v1",
        "https://api.anthropic.com/",
        "https://api.anthropic.com/v1/messages",
        "https://my-app.vercel.app/api/health"
      ]
      const providers = yield* decodeProviderList(document(own.map((probeUrl, i) => ({ ...fly, id: `p${i}`, probeUrl }))))
      assert.deepStrictEqual(providers.map(({ probeUrl }) => probeUrl), own)
      assert.deepStrictEqual(yield* decodeProviderList(document([fly])), [fly])
    }))

  it.effect("ships no default it would move", () =>
    Effect.gen(function*() {
      const defaults = yield* defaultProviders
      assert.deepStrictEqual(yield* Effect.flatMap(encodeProviderList(defaults), decodeProviderList), defaults)
    }))

  it.effect("keeps a provider under no group that way", () =>
    Effect.gen(function*() {
      const { group: _, ...ungrouped } = fly
      const json = yield* encodeProviderList([github, ungrouped])
      assert.deepStrictEqual(JSON.parse(json).providers, [github, ungrouped])
      assert.deepStrictEqual(yield* decodeProviderList(json), [github, ungrouped])
      assert.deepStrictEqual(groupsOf([ungrouped, github, { ...fly, group: "" }]), ["work"])
    }))

  it.effect("decodes an empty list", () =>
    Effect.gen(function*() {
      assert.deepStrictEqual(yield* decodeProviderList(document([])), [])
    }))

  it.effect("says a document isn't JSON", () =>
    Effect.gen(function*() {
      const error = yield* failure("{not json")
      assert.strictEqual(error.reason, "not-json")
      assert.strictEqual(error.message, "It isn't JSON.")
    }))

  it.effect("says JSON that isn't a hearsay list isn't one", () =>
    Effect.gen(function*() {
      for (const text of ['{"name":"package.json"}', '"providers"', "null", JSON.stringify({ format: "other", version: 1 })]) {
        assert.strictEqual((yield* failure(text)).reason, "not-a-provider-list", text)
      }
    }))

  it.effect("says a list from a newer version of hearsay is one", () =>
    Effect.gen(function*() {
      const error = yield* failure(JSON.stringify({ format: providerListFormat, version: 2, providers: [], tags: [] }))
      assert.strictEqual(error.reason, "newer-version")
      assert.strictEqual(error.message, "It was saved by a newer version of hearsay.")
    }))

  it.effect("points at the provider that isn't valid", () =>
    Effect.gen(function*() {
      const error = yield* failure(document([github, { ...fly, kind: "pingdom" }]))
      assert.strictEqual(error.reason, "invalid")
      assert.include(error.message, '["providers"][1]["kind"]')
    }))

  it.effect("points into an old bare array too", () =>
    Effect.gen(function*() {
      const error = yield* failure(JSON.stringify([{ ...fly, name: 3 }]))
      assert.strictEqual(error.reason, "invalid")
      assert.include(error.message, '[0]["name"]')
    }))

  it.effect("refuses addresses that aren't web pages, so a file can't bring a script link", () =>
    Effect.gen(function*() {
      const error = yield* failure(document([{ ...fly, statusUrl: "javascript:alert(1)" }]))
      assert.strictEqual(error.reason, "invalid")
      assert.include(error.message, "statusUrl")
      assert.strictEqual(
        (yield* failure(document([{ ...fly, probeUrl: "file:///etc/passwd" }]))).reason,
        "invalid"
      )
    }))

  it.effect("refuses ids that aren't a plain path segment, which the router can't print", () =>
    Effect.gen(function*() {
      for (const id of ["", ".", "..", "a/b", "Fly IO", "-fly", "fly?x=1"]) {
        const error = yield* failure(document([{ ...fly, id }]))
        assert.strictEqual(error.reason, "invalid", id)
        assert.include(error.message, '["id"]', id)
      }
      yield* Effect.flip(encodeProviderList([{ ...fly, id: ".." }]))
      assert.deepStrictEqual(yield* decodeProviderList(document([{ ...fly, id: "fly-io-2" }])), [{ ...fly, id: "fly-io-2" }])
    }))

  it.effect("refuses two providers with one id, when reading and when writing", () =>
    Effect.gen(function*() {
      const error = yield* failure(document([fly, { ...github, id: "fly-io" }]))
      assert.strictEqual(error.reason, "invalid")
      assert.include(error.message, 'Two providers share the id "fly-io"')
      yield* Effect.flip(encodeProviderList([fly, fly]))
    }))
})
