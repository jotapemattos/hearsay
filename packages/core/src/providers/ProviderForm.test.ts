import { BlockedStatusPage, UnreachableStatusPage, UnreadableStatusPage } from "#domain/Provider"
import { assert, describe, it } from "@effect/vitest"
import { platformRequest, platformRequestUrl } from "./ProviderForm.ts"

describe("platformRequestUrl", () => {
  it("opens the platform-request template with the page filled in", () => {
    const url = new URL(platformRequestUrl("https://status.openbot.run/?lang=en&x=1"))
    assert.strictEqual(`${url.origin}${url.pathname}`, "https://github.com/jotapemattos/hearsay/issues/new")
    assert.strictEqual(url.searchParams.get("template"), "platform-request.yml")
    assert.strictEqual(url.searchParams.get("title"), "Read status pages like status.openbot.run")
    assert.strictEqual(url.searchParams.get("url"), "https://status.openbot.run/?lang=en&x=1")
    assert.deepStrictEqual([...url.searchParams.keys()], ["template", "title", "url"])
  })
})

describe("platformRequest", () => {
  it("is offered for a page hearsay can't read, but not one it can't reach", () => {
    const url = "https://status.openbot.run"
    assert.strictEqual(platformRequest(new UnreadableStatusPage({ url })), platformRequestUrl(url))
    assert.strictEqual(platformRequest(new BlockedStatusPage({ url })), platformRequestUrl(url))
    assert.isNull(platformRequest(new UnreachableStatusPage({ url })))
  })
})
