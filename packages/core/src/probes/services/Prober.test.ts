import { assert, describe, it } from "@effect/vitest"
import { type Duration, Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { type Answer, FakeNetwork } from "../../testing/FakeNetwork.ts"
import { ProbeAnswer, Prober } from "./Prober.ts"

const probe = (answer: Answer, latency?: Duration.Input) =>
  Effect.gen(function*() {
    return yield* (yield* Prober).probe("https://api.example.com")
  }).pipe(Effect.provide(Prober.layerFetch), Effect.provide(FakeNetwork.layer(answer, latency)))

describe("Prober.layerFetch", () => {
  // Anything short of a 5xx means the service is there.
  it.effect("counts any answer below 500 as up, and measures it", () =>
    Effect.gen(function*() {
      for (const status of [200, 401, 404]) {
        const fiber = yield* Effect.forkChild(probe(() => new Response(null, { status }), "80 millis"))
        yield* TestClock.adjust("80 millis")
        assert.deepStrictEqual(yield* Fiber.join(fiber), ProbeAnswer.Read({ status, latencyMillis: 80 }))
      }
    }))

  it.effect("fails as HttpError on a server error", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(probe(() => new Response(null, { status: 502 })))
      assert.deepStrictEqual(error._tag === "HttpError" && error.status, 502)
    }))

  // The browser refuses to show the status, so it can't count as fine.
  it.effect("says the status was hidden when the address can't be read", () =>
    Effect.gen(function*() {
      const answer = yield* probe(() => "unreadable")
      assert.deepStrictEqual(answer, ProbeAnswer.Hidden({ latencyMillis: 0 }))
    }))

  // It's asked twice, 12 seconds in all, and neither request is late.
  it.effect("gives each request its own timeout, and measures the one that answered", () =>
    Effect.gen(function*() {
      const fiber = yield* Effect.forkChild(probe(() => "unreadable", "6 seconds"))
      yield* TestClock.adjust("12 seconds")
      assert.deepStrictEqual(yield* Fiber.join(fiber), ProbeAnswer.Hidden({ latencyMillis: 6000 }))
    }))

  it.effect("fails as NetworkError when neither request gets through", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(probe(() => "refused"))
      assert.strictEqual(error._tag, "NetworkError")
    }))

  it.effect("fails as Timeout when nothing answers", () =>
    Effect.gen(function*() {
      const fiber = yield* Effect.forkChild(Effect.flip(probe(() => undefined)))
      yield* TestClock.adjust("10 seconds")
      const error = yield* Fiber.join(fiber)
      assert.strictEqual(error._tag, "Timeout")
    }))
})
