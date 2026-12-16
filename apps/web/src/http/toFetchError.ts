import { DecodeError, type FetchError, HttpError, NetworkError, Timeout } from "#domain/FetchError"
import { type Cause, Duration, Match, type Schema } from "effect"
import type { HttpClientError } from "effect/http"

// Folds the errors of the HTTP client, the decoder and the timeout into
// our four. `Match.valueTags` is exhaustive: a new upstream error is a type
// error here rather than an unhandled case at runtime.
export const toFetchError = (url: string, timeout: Duration.Duration) =>
  (error: HttpClientError.HttpClientError | Schema.SchemaError | Cause.TimeoutError): FetchError =>
    Match.valueTags(error, {
      TimeoutError: () => new Timeout({ url, afterMillis: Duration.toMillis(timeout) }),
      SchemaError: ({ message }) => new DecodeError({ url, message }),
      HttpClientError: ({ reason }) =>
        Match.valueTags(reason, {
          StatusCodeError: ({ response }) => new HttpError({ url, status: response.status }),
          DecodeError: ({ message }) => new DecodeError({ url, message }),
          EmptyBodyError: ({ message }) => new DecodeError({ url, message }),
          TransportError: ({ message }) => new NetworkError({ url, message }),
          EncodeError: ({ message }) => new NetworkError({ url, message }),
          InvalidUrlError: ({ message }) => new NetworkError({ url, message })
        })
    })
