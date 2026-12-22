import { assert, describe, it } from "@effect/vitest"
import { DateTime } from "effect"
import { HttpError, NetworkError, Timeout } from "#domain/FetchError"
import type { ObservedStatus, ProbeResult } from "#domain/Observation"
import type { Provider } from "#domain/Provider"
import type { ReportedStatus } from "#domain/ReportedStatus"
import type { ProviderSummary } from "./summary.ts"
import { headline, outageSince, shortTimeLabel, theySay, weSee } from "./testimony.ts"

const at = (seconds: number) => DateTime.makeUnsafe(1_800_000_000_000 + seconds * 1000)
const url = "https://example.vercel.app"
const ok = (s: number, latencyMillis: number): ProbeResult => ({ _tag: "ProbeOk", at: at(s), latencyMillis, status: 200 })
const timeout = (s: number): ProbeResult => ({
  _tag: "ProbeFailed",
  at: at(s),
  error: new Timeout({ url, afterMillis: 5000 })
})
const reachable = (s: number): ProbeResult => ({ _tag: "ProbeReachable", at: at(s), latencyMillis: 100 })
const wentDark = (s: number, lastRead: number): ProbeResult => ({
  _tag: "ProbeReachable",
  at: at(s),
  latencyMillis: 100,
  lastReadAt: at(lastRead)
})
const badGateway = (s: number): ProbeResult => ({
  _tag: "ProbeFailed",
  at: at(s),
  error: new HttpError({ url, status: 502 })
})

const refused = (s: number): ProbeResult => ({
  _tag: "ProbeFailed",
  at: at(s),
  error: new NetworkError({ url, message: "Failed to fetch" })
})

const status = (overrides: Partial<ReportedStatus> = {}): ReportedStatus => ({
  indicator: "none",
  description: "All Systems Operational",
  components: [],
  incidents: [],
  updatedAt: at(0),
  ...overrides
})

describe("theySay", () => {
  it("quotes the headline, then the components and incidents", () => {
    const components = [
      { id: "a", name: "API", status: "operational" as const },
      { id: "b", name: "CDN", status: "degraded_performance" as const }
    ]
    assert.strictEqual(
      theySay(status({ components })),
      "All Systems Operational. 1 of 2 components healthy, no active incidents."
    )
  })

  it("skips the components a page doesn't list", () => {
    assert.strictEqual(theySay(status()), "All Systems Operational. No active incidents.")
  })
})

describe("weSee", () => {
  const observed: ObservedStatus = {
    probes: [ok(0, 100), timeout(30), badGateway(60), timeout(90), ok(120, 300)]
  }

  it("counts the failures, most common kind first", () => {
    assert.deepStrictEqual(weSee(observed), {
      lead: "3 of the last 5 checks failed.",
      detail: "Timeout ×2, HttpError 502 ×1. p50 200 ms."
    })
  })

  it("names an extension as the other suspect while requests don't get through", () => {
    assert.deepStrictEqual(weSee({ probes: [ok(0, 100), refused(30), refused(60)] }), {
      lead: "2 of the last 3 checks failed.",
      detail: "NetworkError ×2. It may be down, or a browser extension may be blocking the request. p50 100 ms."
    })
    for (const latest of [ok(60, 100), badGateway(60), timeout(60)]) {
      assert.notInclude(weSee({ probes: [refused(0), refused(30), latest] }).detail, "extension")
    }
  })

  it("suspects our connection instead when the headline does", () => {
    assert.strictEqual(
      weSee({ probes: [refused(0), refused(30)] }, true).detail,
      "NetworkError ×2. Probably your connection: not one status page could be reached."
    )
    assert.strictEqual(weSee({ probes: [refused(0), ok(30, 100)] }, true).detail, "NetworkError ×1. p50 100 ms.")
  })

  it("says so when every check passed", () => {
    assert.strictEqual(weSee({ probes: [ok(0, 100)] }).lead, "The one check so far passed.")
    assert.strictEqual(weSee({ probes: [ok(0, 100), ok(30, 120)] }).lead, "All 2 recent checks passed.")
  })

  it("counts the slow ones among those that passed", () => {
    assert.deepStrictEqual(weSee({ probes: [ok(0, 1500), ok(30, 2500)] }), {
      lead: "All 2 recent checks passed.",
      detail: "2 slower than 1,000 ms. p50 2,000 ms."
    })
  })

  it("never says a hidden status passed", () => {
    assert.strictEqual(weSee({ probes: [reachable(0)] }).lead, "The one check so far got an answer.")
    assert.deepStrictEqual(weSee({ probes: [reachable(0), reachable(30)] }), {
      lead: "All 2 recent checks got an answer.",
      detail: "This address won't let a browser read its status, so we can't rule out errors. p50 100 ms."
    })
    assert.deepStrictEqual(weSee({ probes: [reachable(0), ok(30, 100), timeout(60)] }), {
      lead: "1 of the last 3 checks failed.",
      detail: "Timeout ×1. 1 hid its status, so we can't rule out errors. p50 100 ms."
    })
  })

  it("says when an address that hides its status was last readable", () => {
    assert.include(
      weSee({ probes: [ok(0, 100), wentDark(30, 0), wentDark(60, 0)] }).detail,
      `2 hid their status, so we can't rule out errors. The address was readable until ${shortTimeLabel(at(0))}.`
    )
    assert.notInclude(weSee({ probes: [wentDark(30, 0), ok(60, 100)] }).detail, "readable until")
  })

  it("dates the outage from its first failure", () => {
    assert.deepStrictEqual(outageSince(observed), at(30))
  })
})

describe("headline", () => {
  const summary = (name: string, tone: ProviderSummary["claim"]["tone"], silent = false): ProviderSummary => ({
    provider: { id: name, name, group: "", kind: "statuspage", statusUrl: "" } satisfies Provider,
    claim: { tone, text: "", failed: tone === "error" },
    incidents: undefined,
    probes: undefined,
    silent
  })

  it("names who admits a problem and who keeps quiet", () => {
    assert.strictEqual(
      headline([summary("GitHub", "ok"), summary("Cloudflare", "minor"), summary("Vercel", "ok", true)], false),
      "Them, mostly. 1 of 3 services is fine, Cloudflare admits a problem and Vercel is keeping quiet about one."
    )
  })

  it("counts instead of naming past two", () => {
    const degraded = ["A", "B", "C"].map((name) => summary(name, "minor"))
    assert.strictEqual(
      headline([summary("GitHub", "ok"), ...degraded], false),
      "Them, mostly. 1 of 4 services is fine, 3 services admit problems."
    )
  })

  it("clears everyone when all agree", () => {
    assert.strictEqual(
      headline([summary("GitHub", "ok"), summary("npm", "ok")], false),
      "Neither. Every service says it's fine, and our probes agree."
    )
  })

  it("only claims agreement where the status could be read", () => {
    const hiding = (name: string): ProviderSummary => ({
      ...summary(name, "ok"),
      probes: { recent: [reachable(0)], uptime: "≤100%", hidden: true }
    })
    assert.strictEqual(
      headline([summary("GitHub", "ok"), hiding("Cloudflare")], false),
      "Neither, as far as we can tell. Every service says it's fine, but Cloudflare hides its status from our probes."
    )
    assert.strictEqual(
      headline([hiding("A"), hiding("B"), hiding("C")], false),
      "Neither, as far as we can tell. Every service says it's fine, but 3 services hide their status from our probes."
    )
  })

  it("blames us when nothing answers", () => {
    assert.match(headline([summary("GitHub", "error")], true), /^Probably you\./)
  })
})
