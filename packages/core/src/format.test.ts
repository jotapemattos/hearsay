import { assert, describe, it } from "@effect/vitest"
import { Duration } from "effect"
import { intervalLabel, uptimeLabel } from "./format.ts"

describe("intervalLabel", () => {
  it("uses the largest whole unit", () => {
    assert.strictEqual(intervalLabel(Duration.seconds(30)), "30s")
    assert.strictEqual(intervalLabel(Duration.seconds(90)), "90s")
    assert.strictEqual(intervalLabel(Duration.minutes(1)), "1m")
    assert.strictEqual(intervalLabel(Duration.hours(2)), "2h")
  })
})

describe("uptimeLabel", () => {
  it("marks a share that's only the most it could be", () => {
    assert.strictEqual(uptimeLabel(1), "100%")
    assert.strictEqual(uptimeLabel(1, true), "≤100%")
    assert.strictEqual(uptimeLabel(0.95, true), "≤95%")
    assert.strictEqual(uptimeLabel(0, true), "0%")
    assert.strictEqual(uptimeLabel(undefined, true), "—")
  })
})
