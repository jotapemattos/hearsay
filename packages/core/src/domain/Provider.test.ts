import { assert, describe, it } from "@effect/vitest"
import { Option, Schema } from "effect"
import { newProviderId, ProviderDraft } from "./Provider.ts"

describe("newProviderId", () => {
  it("reads like the name", () => {
    assert.strictEqual(newProviderId("Fly.io", []), "fly-io")
    assert.strictEqual(newProviderId("  Linear  App ", []), "linear-app")
  })

  it("is never taken", () => {
    assert.strictEqual(newProviderId("GitHub", ["github"]), "github-2")
    assert.strictEqual(newProviderId("GitHub", ["github", "github-2"]), "github-3")
  })

  it("falls back when nothing of the name is left", () => {
    assert.strictEqual(newProviderId("さくら", []), "provider")
  })
})

describe("ProviderDraft", () => {
  const decode = Schema.decodeUnknownOption(ProviderDraft)
  const draft = { name: "Fly.io", group: "side projects", statusUrl: "https://status.flyio.net" }

  it("accepts a provider without a probe", () => {
    assert.deepStrictEqual(decode(draft), Option.some(draft))
  })

  it("refuses addresses we couldn't fetch", () => {
    for (const statusUrl of ["status.flyio.net", "ftp://status.flyio.net", "https://localhost", ""]) {
      assert.isTrue(Option.isNone(decode({ ...draft, statusUrl })), statusUrl)
    }
  })

  it("refuses an empty probe address rather than storing one", () => {
    assert.isTrue(Option.isNone(decode({ ...draft, probeUrl: "" })))
  })
})
