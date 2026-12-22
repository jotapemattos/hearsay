import { type FetchError, HttpError } from "#domain/FetchError"
import { Context, Duration, Effect, Layer, Schema } from "effect"
import { FetchHttpClient, type Headers, HttpClient, HttpClientRequest } from "effect/http"
import { UiSchema } from "effect/ui"
import { toFetchError } from "../../http/toFetchError.ts"

const timeout = Duration.seconds(10)

// What a service that's there answered with: a status we could read, or one
// the browser kept from us. A Schema, since the form's check answers with it.
export const ProbeAnswer = UiSchema.TaggedEnum({
  Read: { status: Schema.Number, latencyMillis: Schema.Number },
  Hidden: { latencyMillis: Schema.Number }
})
export type ProbeAnswer = typeof ProbeAnswer.Type

// Anthropic lets a browser read its API only when the request carries this
// header, its documented opt-in. It guards against shipping an API key to
// the browser, and a probe has none: without one, a healthy answer is 401.
const anthropicOrigin = "https://api.anthropic.com"
const anthropicOptIn = { "anthropic-dangerous-direct-browser-access": "true" }

// Checks a provider's own service from where hearsay runs: the "we see"
// half. A 5xx fails; any other status is an answer, since a 401 or a 404 is
// normal without a login.
export class Prober extends Context.Service<Prober, {
  probe(url: string): Effect.Effect<ProbeAnswer, FetchError>
}>()("hearsay/probes/Prober") {
  // A browser only shows another origin's status if that origin allows it
  // with CORS headers, and refuses the whole read otherwise. So a refused
  // read is asked again in `no-cors` mode, which hides the status (it reads
  // 0) but still tells an answer from silence. Bun has no origins, so the
  // terminal always reads the status.
  static readonly layerFetch = Layer.effect(
    Prober,
    Effect.gen(function*() {
      // Closing the scope aborts the request, so a body nobody reads isn't
      // downloaded. GET, because several APIs refuse HEAD.
      const client = HttpClient.withScope(yield* HttpClient.HttpClient)

      // Each request has its own timeout: a slow address that hides its
      // status is slow twice. Timed with the Clock, so tests can drive it
      // with TestClock.
      const ask = (url: string, init: RequestInit, headers: Headers.Input = {}) =>
        client.execute(HttpClientRequest.get(url, { headers })).pipe(
          Effect.timed,
          Effect.timeout(timeout),
          Effect.scoped,
          Effect.provideService(FetchHttpClient.RequestInit, { ...init, cache: "no-store" }),
          Effect.provideService(HttpClient.TracerPropagationEnabled, false)
        )

      // Asks to read the status. A redirect would carry Anthropic's header to
      // whatever address it names, so a request with the header refuses one:
      // it fails like an unreadable answer, and is asked again without it.
      const read = (url: string) =>
        URL.parse(url)?.origin === anthropicOrigin
          ? ask(url, { mode: "cors", redirect: "error" }, anthropicOptIn)
          : ask(url, { mode: "cors" })

      const probe = Effect.fn("Prober.probe")(function*(url: string) {
        const [elapsed, { status }] = yield* read(url).pipe(
          Effect.catchReason("HttpClientError", "TransportError", () => ask(url, { mode: "no-cors" })),
          Effect.mapError(toFetchError(url, timeout))
        )
        const latencyMillis = Duration.toMillis(elapsed)
        if (status === 0) return ProbeAnswer.Hidden({ latencyMillis })
        if (status >= 500) return yield* new HttpError({ url, status })
        return ProbeAnswer.Read({ status, latencyMillis })
      })

      return Prober.of({ probe })
    })
  )

  // Answers from a table keyed by URL, for fixtures and tests. A URL missing
  // from the table never answers.
  static readonly layerFixture = (answers: ReadonlyMap<string, Effect.Effect<ProbeAnswer, FetchError>>) =>
    Layer.succeed(Prober, Prober.of({ probe: (url) => answers.get(url) ?? Effect.never }))
}
