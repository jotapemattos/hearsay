import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { FakeNetwork } from "../../testing/FakeNetwork.ts"
import { Prober } from "./Prober.ts"

const probe = (answer: (url: URL) => Response | undefined) =>
  Effect.gen(function*() {
    return yield* (yield* Prober).probe("https://api.example.com")
  }).pipe(Effect.provide(Prober.layerBrowser), Effect.provide(FakeNetwork.layer(answer)))

describe("Prober.layerBrowser", () => {
  // In the browser a `no-cors` answer is opaque, with status 0. Anything
  // short of a 5xx means the service is there.
  it.effect("counts any answer below 500 as up, and measures it", () =>
    Effect.gen(function*() {
      const latency = yield* probe(() => new Response(null, { status: 404 }))
      assert.isAtLeast(latency, 0)
    }))

  it.effect("fails as HttpError on a server error", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(probe(() => new Response(null, { status: 502 })))
      assert.deepStrictEqual(error._tag === "HttpError" && error.status, 502)
    }))

  it.effect("fails as Timeout when nothing answers", () =>
    Effect.gen(function*() {
      const fiber = yield* Effect.forkChild(Effect.flip(probe(() => undefined)))
      yield* TestClock.adjust("10 seconds")
      const error = yield* Fiber.join(fiber)
      assert.strictEqual(error._tag, "Timeout")
    }))
})
