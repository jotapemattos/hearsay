import { assert, describe, it } from "@effect/vitest"
import { DateTime } from "effect"
import { Timeout } from "#domain/FetchError"
import type { ObservedStatus, ReportedTimeline } from "#domain/Observation"
import type { Provider } from "#domain/Provider"
import { medianLatency } from "#domain/Signals"
import { AsyncResult } from "effect/reactivity"
import { summarize, verdictOf } from "./summary.ts"

const at = (seconds: number) => DateTime.makeUnsafe(1_800_000_000_000 + seconds * 1000)
const provider: Provider = {
  id: "vercel",
  name: "Vercel",
  group: "Side projects",
  kind: "statuspage",
  statusUrl: "https://www.vercel-status.com",
  probeUrl: "https://example.vercel.app"
}

const claiming = (indicator: "none" | "minor" | "critical"): ReportedTimeline => ({
  samples: [{
    _tag: "Reported",
    at: at(0),
    status: { indicator, description: "", components: [], incidents: [], updatedAt: at(0) }
  }]
})
const failing: ObservedStatus = {
  probes: [0, 30, 60].map((s) => ({
    _tag: "ProbeFailed" as const,
    at: at(s + 1),
    error: new Timeout({ url: "https://example.vercel.app", afterMillis: 5000 })
  }))
}

describe("verdictOf", () => {
  it("reads the page's indicator", () => {
    assert.strictEqual(verdictOf(summarize(provider, AsyncResult.success(claiming("none")), undefined)), "operational")
    assert.strictEqual(verdictOf(summarize(provider, AsyncResult.success(claiming("minor")), undefined)), "degraded")
    assert.strictEqual(verdictOf(summarize(provider, AsyncResult.success(claiming("critical")), undefined)), "outage")
    assert.strictEqual(verdictOf(summarize(provider, undefined, undefined)), "loading")
  })

  it("puts a silent outage above a green page", () => {
    const summary = summarize(provider, AsyncResult.success(claiming("none")), AsyncResult.success(failing))
    assert.strictEqual(verdictOf(summary), "silent")
  })
})

describe("medianLatency", () => {
  const ok = (latencyMillis: number) => ({ _tag: "ProbeOk" as const, at: at(0), latencyMillis, status: 200 })

  it("skips failed probes", () => {
    assert.strictEqual(medianLatency({ probes: [ok(300), ...failing.probes, ok(100), ok(200)] }), 200)
  })

  it("averages the middle two of an even count", () => {
    assert.strictEqual(medianLatency({ probes: [ok(100), ok(400)] }), 250)
  })

  it("has none without a successful probe", () => {
    assert.strictEqual(medianLatency(failing), undefined)
  })
})
