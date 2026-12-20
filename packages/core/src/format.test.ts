import { assert, describe, it } from "@effect/vitest"
import { Duration } from "effect"
import { intervalLabel } from "./format.ts"

describe("intervalLabel", () => {
  it("uses the largest whole unit", () => {
    assert.strictEqual(intervalLabel(Duration.seconds(30)), "30s")
    assert.strictEqual(intervalLabel(Duration.seconds(90)), "90s")
    assert.strictEqual(intervalLabel(Duration.minutes(1)), "1m")
    assert.strictEqual(intervalLabel(Duration.hours(2)), "2h")
  })
})
