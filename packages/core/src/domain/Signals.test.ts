import { assert, describe, it } from "@effect/vitest"
import { DateTime } from "effect"
import { HttpError, NetworkError } from "./FetchError.ts"
import { type ObservedStatus, type ProbeReachable, type ProbeResult, type ReportedTimeline, type ReportSample, withLastRead } from "./Observation.ts"
import type { ReportedStatus } from "./ReportedStatus.ts"
import { claimsAtProbes, hidesStatus, isSilentOutage, looksLikeItsMe, uptime } from "./Signals.ts"

const at = (seconds: number) => DateTime.makeUnsafe(1_800_000_000_000 + seconds * 1000)
const network = new NetworkError({ url: "https://x.example", message: "Failed to fetch" })
const allOk: ReportedStatus = {
  indicator: "none",
  description: "All Systems Operational",
  components: [],
  incidents: [],
  updatedAt: at(0)
}

const ok = (s: number): ProbeResult => ({ _tag: "ProbeOk", at: at(s), latencyMillis: 50, status: 200 })
const failed = (s: number): ProbeResult => ({ _tag: "ProbeFailed", at: at(s), error: network })
const reachable = (s: number): typeof ProbeReachable.Type => ({ _tag: "ProbeReachable", at: at(s), latencyMillis: 50 })
const reported = (s: number, status = allOk): ReportSample => ({ _tag: "Reported", at: at(s), status })
const unreachable = (s: number): ReportSample => ({ _tag: "ReportFailed", at: at(s), error: network })

const timeline = (...samples: Array<ReportSample>): ReportedTimeline => ({ samples })
const probes = (...list: Array<ProbeResult>): ObservedStatus => ({ probes: list })

describe("uptime", () => {
  it("is the share of probes that succeeded", () => {
    assert.strictEqual(uptime(probes(ok(0), failed(30), ok(60), ok(90))), 0.75)
  })

  it("counts a hidden status as up, and says it's only the most it could be", () => {
    const mixed = probes(ok(0), reachable(30), failed(60), reachable(90))
    assert.strictEqual(uptime(mixed), 0.75)
    assert.isTrue(hidesStatus(mixed))
    assert.isFalse(hidesStatus(probes(ok(0), failed(30))))
  })

  it("is unknown before the first probe", () => {
    assert.isUndefined(uptime(probes()))
  })
})

describe("isSilentOutage", () => {
  it("flags a vendor that says all is well while our probes fail", () => {
    assert.isTrue(isSilentOutage(timeline(reported(0), reported(60)), probes(ok(0), failed(30), failed(60), failed(90))))
  })

  it("trusts the vendor when it already reports a problem", () => {
    const degraded = { ...allOk, indicator: "minor" as const, description: "Degraded" }
    assert.isFalse(isSilentOutage(timeline(reported(60, degraded)), probes(failed(30), failed(60), failed(90))))
  })

  it("waits for enough probes before saying anything", () => {
    assert.isFalse(isSilentOutage(timeline(reported(60)), probes(failed(30), failed(60))))
  })

  it("never accuses a vendor on hidden statuses alone", () => {
    const green = timeline(reported(0), reported(60))
    assert.isFalse(isSilentOutage(green, probes(ok(0), reachable(30), reachable(60), reachable(90), reachable(120))))
    // Real failures among them still count.
    assert.isTrue(isSilentOutage(green, probes(reachable(0), failed(30), failed(60), reachable(90), failed(120))))
    assert.isFalse(isSilentOutage(green, probes(reachable(0), failed(30), reachable(60), reachable(90), failed(120))))
  })

  // We were offline from 10s to 100s: the probes failed because of us.
  it("ignores probes from before we last failed to read the status page", () => {
    const afterOurOutage = timeline(reported(0), unreachable(60), reported(105))
    assert.isFalse(isSilentOutage(afterOurOutage, probes(ok(0), failed(30), failed(60), failed(90))))
  })
})

describe("withLastRead", () => {
  const until = (s: number) => ({ ...reachable(s), lastReadAt: at(30) })

  it("tells a hidden status when its address was last readable", () => {
    assert.deepStrictEqual(withLastRead([ok(0), ok(30)], reachable(60)), { ...reachable(60), lastReadAt: at(30) })
    // An error we could read is a status, a dead connection isn't.
    const badGateway: ProbeResult = { _tag: "ProbeFailed", at: at(30), error: new HttpError({ url: "", status: 502 }) }
    assert.deepStrictEqual(withLastRead([ok(0), badGateway, failed(45)], reachable(60)), { ...reachable(60), lastReadAt: at(30) })
  })

  it("remembers it after the readable probes are gone", () => {
    assert.deepStrictEqual(withLastRead([until(60), until(90)], reachable(120)), { ...reachable(120), lastReadAt: at(30) })
  })

  it("says nothing of an address that was never readable, or is again", () => {
    assert.deepStrictEqual(withLastRead([reachable(0), failed(30)], reachable(60)), reachable(60))
    assert.deepStrictEqual(withLastRead([until(60)], ok(90)), ok(90))
  })
})

describe("looksLikeItsMe", () => {
  it("blames our connection when no status page could be reached", () => {
    assert.isTrue(looksLikeItsMe([unreachable(60), unreachable(61)]))
  })

  it("doesn't when one page still answers, or none was read yet", () => {
    assert.isFalse(looksLikeItsMe([unreachable(60), reported(61)]))
    assert.isFalse(looksLikeItsMe([unreachable(60), undefined]))
    assert.isFalse(looksLikeItsMe([]))
  })
})

describe("claimsAtProbes", () => {
  it("pairs each probe with the page's latest read before it", () => {
    const first = reported(10)
    const second = unreachable(70)
    assert.deepStrictEqual(
      claimsAtProbes(timeline(first, second), probes(ok(0), ok(30), failed(70), ok(90))),
      [first, first, second, second]
    )
  })

  it("has no claim before the page is read", () => {
    assert.deepStrictEqual(claimsAtProbes(timeline(), probes(ok(0))), [undefined])
  })
})
