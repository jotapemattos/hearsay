import type { FetchError } from "#domain/FetchError"
import { Duration, Effect, type Schema } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { toFetchError } from "./toFetchError.ts"

const timeout = Duration.seconds(10)

// GETs `url` and decodes its JSON body with `schema`, failing with one of
// our `FetchError`s. Every status source reads through this.
export const readJson = <S extends Schema.Top>(client: HttpClient.HttpClient, url: string, schema: S) =>
  client.pipe(HttpClient.filterStatusOk).get(url).pipe(
    Effect.flatMap(HttpClientResponse.schemaBodyJson(schema)),
    Effect.timeout(timeout),
    Effect.mapError(toFetchError(url, timeout)),
    // No `b3`/`traceparent` headers to third parties. Custom headers make
    // the browser send a CORS preflight, and pages that don't allow them
    // (status.openai.com) then fail as a network error.
    Effect.provideService(HttpClient.TracerPropagationEnabled, false)
  ) as Effect.Effect<S["Type"], FetchError, S["DecodingServices"]>

// A status page's address without its trailing slashes, to append paths to.
export const base = (statusUrl: string) => statusUrl.replace(/\/+$/u, "")
