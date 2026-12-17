import { type FetchError, HttpError } from "#domain/FetchError"
import { Context, Duration, Effect, Layer } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { toFetchError } from "../../http/toFetchError.ts"

const timeout = Duration.seconds(10)

// Checks a provider's own service from where hearsay runs: the "we see"
// half.
// A probe succeeds with its latency in milliseconds.
export class Prober extends Context.Service<Prober, {
  probe(url: string): Effect.Effect<number, FetchError>
}>()("hearsay/probes/Prober") {
  // Probes with `fetch` in `no-cors` mode. In a browser, most APIs don't
  // allow other origins to read their responses, but a no-cors request still
  // completes, or fails, like any other: that's enough to measure
  // reachability and latency. The response is opaque (status 0), so only a
  // readable 5xx counts as an HTTP error. Bun has no origins and ignores the
  // mode, so the terminal reads the real status.
  static readonly layerFetch = Layer.effect(
    Prober,
    Effect.gen(function*() {
      const client = yield* HttpClient.HttpClient

      const probe = Effect.fn("Prober.probe")(function*(url: string) {
        const [elapsed] = yield* client.execute(HttpClientRequest.head(url)).pipe(
          Effect.flatMap((response) =>
            response.status >= 500 ? Effect.fail(new HttpError({ url, status: response.status })) : Effect.void
          ),
          Effect.timeout(timeout),
          Effect.mapError((error) => error._tag === "HttpError" ? error : toFetchError(url, timeout)(error)),
          // Measured with the Clock, so tests can drive it with TestClock.
          Effect.timed,
          Effect.provideService(FetchHttpClient.RequestInit, { mode: "no-cors", cache: "no-store" }),
          Effect.provideService(HttpClient.TracerPropagationEnabled, false)
        )
        return Duration.toMillis(elapsed)
      })

      return Prober.of({ probe })
    })
  )

  // Answers from a table keyed by URL, for fixtures and tests. A URL missing
  // from the table never answers.
  static readonly layerFixture = (answers: ReadonlyMap<string, Effect.Effect<number, FetchError>>) =>
    Layer.succeed(Prober, Prober.of({ probe: (url) => answers.get(url) ?? Effect.never }))
}
