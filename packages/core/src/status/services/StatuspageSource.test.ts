import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { FakeNetwork, json, summary } from "../../testing/FakeNetwork.ts"
import { StatuspageSource } from "./StatuspageSource.ts"

const page = { kind: "statuspage", statusUrl: "https://status.example.com/" } as const
const summaryUrl = "https://status.example.com/api/v2/summary.json"

// Each test builds the source over a network that answers one way.
const read = (answer: (url: URL) => Response | undefined) =>
  Effect.gen(function*() {
    const source = yield* StatuspageSource
    return yield* source.reported(page)
  }).pipe(Effect.provide(StatuspageSource.layer), Effect.provide(FakeNetwork.layer(answer)))

describe("StatuspageSource", () => {
  it.effect("reads the summary, leaving out component groups", () =>
    Effect.gen(function*() {
      const body = summary({ indicator: "minor", description: "Partially Degraded Service" })
      const status = yield* read((url) =>
        url.href === summaryUrl
          ? json({ ...body, components: [...body.components, { id: "g", name: "Group", status: "operational", group: true }] })
          : undefined
      )
      assert.strictEqual(status.indicator, "minor")
      assert.deepStrictEqual(status.components.map(({ name }) => name), ["API", "Website"])
    }))

  // status.openai.com runs on incident.io, which leaves both fields out.
  it.effect("accepts pages without incidents or component groups", () =>
    Effect.gen(function*() {
      const { incidents: _, ...body } = summary()
      const status = yield* read(() =>
        json({ ...body, components: body.components.map(({ group: _group, ...component }) => component) })
      )
      assert.deepStrictEqual(status.incidents, [])
      assert.strictEqual(status.components.length, 2)
    }))

  it.effect("fails as HttpError when the page answers with an error status", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(read(() => json({}, 503)))
      assert.strictEqual(error._tag, "HttpError")
      assert.strictEqual(error._tag === "HttpError" && error.status, 503)
    }))

  it.effect("fails as DecodeError when the page isn't a Statuspage", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(read(() => new Response("<html>moved</html>", { status: 200 })))
      assert.strictEqual(error._tag, "DecodeError")
    }))

  it.effect("fails as NetworkError when we're offline", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(
        Effect.gen(function*() {
          yield* (yield* FakeNetwork).setOnline(false)
          return yield* (yield* StatuspageSource).reported(page)
        }).pipe(Effect.provide(StatuspageSource.layer), Effect.provide(FakeNetwork.layer(() => json(summary()))))
      )
      assert.strictEqual(error._tag, "NetworkError")
    }))

  // `it.effect` runs on the TestClock, so ten seconds pass when the test says.
  it.effect("fails as Timeout after ten seconds without an answer", () =>
    Effect.gen(function*() {
      const fiber = yield* Effect.forkChild(Effect.flip(read(() => undefined)))
      yield* TestClock.adjust("9 seconds")
      assert.isUndefined(fiber.pollUnsafe())
      yield* TestClock.adjust("1 second")
      const error = yield* Fiber.join(fiber)
      assert.deepStrictEqual(error._tag === "Timeout" && error.afterMillis, 10_000)
    }))
})
