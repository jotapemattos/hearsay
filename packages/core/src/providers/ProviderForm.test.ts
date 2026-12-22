import { type FetchError, HttpError, NetworkError, Timeout } from "#domain/FetchError"
import { BlockedStatusPage, type Provider, UnreachableStatusPage, UnreadableStatusPage } from "#domain/Provider"
import { assert, describe, it } from "@effect/vitest"
import { Cause } from "effect"
import { ProbeAnswer } from "../probes/services/Prober.ts"
import type { InspectedPage } from "../status/services/StatusSource.ts"
import { AsyncResult } from "effect/reactivity"
import {
  checkedPlatformRequest,
  fieldLabels,
  platformRequest,
  platformRequestUrl,
  probeCheck,
  probeToCheck,
  ProviderForm,
  statusUrlProblem,
  valuesOf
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

describe("probeToCheck", () => {
  const github: Provider = {
    id: "github",
    name: "GitHub",
    kind: "statuspage",
    statusUrl: "https://www.githubstatus.com",
    probeUrl: "https://api.github.com/rate_limit"
  }
  const typed = (provider: Provider | null, probeUrl: string) =>
    probeToCheck(provider, ProviderForm.init({ ...valuesOf(provider, ""), probeUrl }))

  it("is a full address, trimmed", () => {
    assert.deepStrictEqual(typed(null, " https://api.example.com "), { probeUrl: "https://api.example.com" })
    assert.isUndefined(typed(null, ""))
    assert.isUndefined(typed(null, "api.example.com"))
  })

  it("isn't the address an edit already probes", () => {
    assert.isUndefined(typed(github, "https://api.github.com/rate_limit"))
    assert.deepStrictEqual(typed(github, "https://api.github.com/zen"), { probeUrl: "https://api.github.com/zen" })
  })
})

describe("probeCheck", () => {
  const url = "https://api.example.com"
  const failed = (error: FetchError) => AsyncResult.failure<ProbeAnswer, FetchError>(Cause.fail(error))

  it("says how the address answers", () => {
    assert.deepStrictEqual(probeCheck(AsyncResult.success(ProbeAnswer.Read({ status: 401, latencyMillis: 80 })), "browser"), {
      tone: "up",
      message: "Readable. Answers 401, which counts as up."
    })
    assert.deepStrictEqual(probeCheck(AsyncResult.success(ProbeAnswer.Hidden({ latencyMillis: 80 })), "browser"), {
      tone: "hidden",
      message: "Answers, but a browser can't read its status. It will show as reachable."
    })
    assert.deepStrictEqual(probeCheck(failed(new HttpError({ url, status: 503 })), "browser"), {
      tone: "trouble",
      message: "Readable. Answers 503, which counts as down."
    })
    assert.deepStrictEqual(probeCheck(failed(new Timeout({ url, afterMillis: 10_000 })), "browser"), {
      tone: "trouble",
      message: "No answer after 10s, which counts as down."
    })
  })

  // A terminal is never refused for being another site.
  it("only blames blocking when a browser asked", () => {
    const unreachable = failed(new NetworkError({ url, message: "Failed to fetch" }))
    assert.strictEqual(
      probeCheck(unreachable, "browser").message,
      "Couldn't reach it from this browser. It may be down, block other sites, or be blocked by a browser extension."
    )
    assert.strictEqual(probeCheck(unreachable, "terminal").message, "Couldn't reach it from this terminal. It may be down.")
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
