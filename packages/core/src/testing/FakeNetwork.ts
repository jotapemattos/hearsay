import { Context, type Duration, Effect, Layer, Ref, type Schema } from "effect"
import { FetchHttpClient, HttpClient, HttpClientError, HttpClientResponse } from "effect/http"

// What the fake answers for one URL: a response, which allows any origin to
// read it; "unreadable", an answer without CORS headers; "refused", which
// fails like a dead service; or nothing, in which case the request hangs
// until a timeout ends it.
export type Answer = (url: URL) => Response | "unreadable" | "refused" | undefined

// The network for tests: a real `HttpClient` whose answers come from a
// function, and a switch that takes it offline. Offline, every request fails
// the way `fetch` does with no connection, as a `TransportError`; so does a
// URL answered "refused".
//
// It follows the request's mode as a browser does. In `cors` mode, the
// default, an unreadable answer fails like a refused one. In `no-cors` mode
// every answer is opaque: status 0, whatever it really was.
export class FakeNetwork extends Context.Service<FakeNetwork, {
  setOnline(online: boolean): Effect.Effect<void>
  // The URLs requested so far, in order.
  readonly requested: Effect.Effect<ReadonlyArray<string>>
}>()("hearsay/testing/FakeNetwork") {
  // Provides `FakeNetwork` and the `HttpClient` that goes through it.
  // Every answer takes `latency`.
  static readonly layer = (answer: Answer, latency: Duration.Input = 0) =>
    Layer.unwrap(
      Effect.gen(function*() {
        const online = yield* Ref.make(true)
        const requested = yield* Ref.make<ReadonlyArray<string>>([])
        const client = HttpClient.make((request, url, _signal, fiber) =>
          Effect.gen(function*() {
            yield* Ref.update(requested, (urls) => [...urls, url.href])
            const response = (yield* Ref.get(online)) ? answer(url) : "refused"
            const opaque = Context.getOrUndefined(fiber.context, FetchHttpClient.RequestInit)?.mode === "no-cors"
            yield* Effect.sleep(latency)
            if (response === "refused" || (response === "unreadable" && !opaque)) {
              return yield* new HttpClientError.HttpClientError({
                reason: new HttpClientError.TransportError({ request, description: "Failed to fetch" })
              })
            }
            return response === undefined
              ? yield* Effect.never
              // `Response.error()` is the one way to make a status of 0.
              : HttpClientResponse.fromWeb(request, opaque || response === "unreadable" ? Response.error() : response)
          })
        )
        return Layer.mergeAll(
          Layer.succeed(FakeNetwork, FakeNetwork.of({ setOnline: (value) => Ref.set(online, value), requested: Ref.get(requested) })),
          Layer.succeed(HttpClient.HttpClient, client)
        )
      })
    )
}

// A JSON response. Tests pass page bodies that are wrong on purpose, so the
// body is any JSON rather than a decoded type.
export const json = (body: Schema.Json, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

// A Statuspage `summary.json` with every component operational, or with the
// given indicator and description.
export const summary = (options: { readonly indicator?: string; readonly description?: string } = {}) => ({
  page: { updated_at: "2026-12-16T09:30:00.000Z" },
  status: { indicator: options.indicator ?? "none", description: options.description ?? "All Systems Operational" },
  components: [
    { id: "api", name: "API", status: "operational", group: false },
    { id: "web", name: "Website", status: "operational", group: false }
  ],
  incidents: []
})
