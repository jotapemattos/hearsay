import { assert, describe, it } from "@effect/vitest"
import { type Duration, Effect, Fiber } from "effect"
import { FetchHttpClient } from "effect/http"
import { TestClock } from "effect/testing"
import { type Answer, FakeNetwork } from "../../testing/FakeNetwork.ts"
import { ProbeAnswer, Prober } from "./Prober.ts"

const probe = (answer: Answer, latency?: Duration.Input) =>
  Effect.gen(function*() {
    return yield* (yield* Prober).probe("https://api.example.com")
  }).pipe(Effect.provide(Prober.layerFetch), Effect.provide(FakeNetwork.layer(answer, latency)))

const optIn = "anthropic-dangerous-direct-browser-access"

// Probes `url` over a stand-in for the browser's `fetch`, to see what each
// address is sent. Like the real one, it follows redirects with the same
// headers, unless the request refuses them.
const sentBy = Effect.fn(function*(url: string, redirects: Readonly<Record<string, string>> = {}) {
  const sent: Array<{ readonly url: string; readonly optIn: string | null }> = []
  const send = (target: string, init: RequestInit): Promise<Response> => {
    sent.push({ url: target, optIn: new Headers(init.headers).get(optIn) })
    const next = redirects[target]
    if (next === undefined) return Promise.resolve(new Response(null, { status: 401 }))
    return init.redirect === "error" ? Promise.reject(new TypeError("Failed to fetch")) : send(next, init)
  }
  const answer = yield* Prober.use((prober) => prober.probe(url)).pipe(
    Effect.provide(Prober.layerFetch),
    Effect.provide(FetchHttpClient.layer),
    Effect.provideService(FetchHttpClient.Fetch, (input, init) => send(String(input), init ?? {}))
  )
  return { answer: answer._tag, sent }
})

describe("Prober.layerFetch and Anthropic's opt-in header", () => {
  const models = "https://api.anthropic.com/v1/models"

  it.effect("sends it to Anthropic's API", () =>
    Effect.gen(function*() {
      assert.deepStrictEqual(yield* sentBy(models), { answer: "Read", sent: [{ url: models, optIn: "true" }] })
    }))

  it.effect("sends it nowhere else, however close the address", () =>
    Effect.gen(function*() {
      for (
        const url of [
          "https://api.openai.com/v1/models",
          "https://anthropic.com/",
          "https://status.anthropic.com/",
          "https://api.anthropic.com.example.com/",
          "https://api.anthropic.com@example.com/",
          "https://example.com/?to=https://api.anthropic.com",
          "https://api.anthropic.com:8443/",
          "http://api.anthropic.com/"
        ]
      ) {
        const { sent } = yield* sentBy(url)
        assert.deepStrictEqual(sent.map((request) => request.optIn), [null], url)
      }
    }))

  // The second request may follow the redirect, since it has no header.
  it.effect("doesn't let a redirect carry it to another host", () =>
    Effect.gen(function*() {
      const elsewhere = "https://example.com/models"
      assert.deepStrictEqual((yield* sentBy(models, { [models]: elsewhere })).sent, [
        { url: models, optIn: "true" },
        { url: models, optIn: null },
        { url: elsewhere, optIn: null }
      ])
    }))

  it.effect("isn't added when another host redirects to Anthropic", () =>
    Effect.gen(function*() {
      const from = "https://example.com/claude"
      const { sent } = yield* sentBy(from, { [from]: models })
      assert.deepStrictEqual(sent, [{ url: from, optIn: null }, { url: models, optIn: null }])
    }))
})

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
