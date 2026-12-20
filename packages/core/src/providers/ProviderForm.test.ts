import { BlockedStatusPage, UnreachableStatusPage, UnreadableStatusPage } from "#domain/Provider"
import { assert, describe, it } from "@effect/vitest"
import { Cause } from "effect"
import type { InspectedPage } from "../status/services/StatusSource.ts"
import { AsyncResult } from "effect/reactivity"
import {
  checkedPlatformRequest,
  fieldLabels,
  platformRequest,
  platformRequestUrl,
  statusUrlProblem
} from "./ProviderForm.ts"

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

describe("checkedPlatformRequest", () => {
  it("offers the request when the check before saving refuses a page", () => {
    const url = "https://status.openbot.run"
    const refused = (error: UnreadableStatusPage | UnreachableStatusPage) =>
      AsyncResult.failure<InspectedPage, UnreadableStatusPage | UnreachableStatusPage>(Cause.fail(error))
    assert.strictEqual(checkedPlatformRequest(refused(new UnreadableStatusPage({ url }))), platformRequestUrl(url))
    assert.isNull(checkedPlatformRequest(refused(new UnreachableStatusPage({ url }))))
    assert.isNull(checkedPlatformRequest(AsyncResult.initial(true)))
  })
})

describe("status page wording", () => {
  it("names every platform in the hint", () => {
    assert.strictEqual(
      fieldLabels.statusUrl.hint,
      "Works with status pages hosted on Atlassian Statuspage, incident.io, OpenStatus, Better Stack, Instatus, " +
        "Cachet, and Statuspal."
    )
  })

  // The refusal replaces the hint under the field, so it can't lean on it.
  it("says what it reads when it refuses a page", () => {
    assert.strictEqual(
      statusUrlProblem(new UnreadableStatusPage({ url: "https://status.openbot.run" })),
      "hearsay can't read this page. It only reads status pages hosted on Atlassian Statuspage, incident.io, " +
        "OpenStatus, Better Stack, Instatus, Cachet, or Statuspal."
    )
  })
})
