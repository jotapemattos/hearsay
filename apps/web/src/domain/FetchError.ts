import { Schema } from "effect"

// Every way a request to a provider can fail. Status sources and the prober
// both fail with `FetchError`, so a row can tell the four apart.

export class Timeout extends Schema.TaggedError<Timeout>()("Timeout", {
  url: Schema.String,
  afterMillis: Schema.Number
}) {}

export class HttpError extends Schema.TaggedError<HttpError>()("HttpError", {
  url: Schema.String,
  status: Schema.Number
}) {}

export class NetworkError extends Schema.TaggedError<NetworkError>()("NetworkError", {
  url: Schema.String,
  message: Schema.String
}) {}

export class DecodeError extends Schema.TaggedError<DecodeError>()("DecodeError", {
  url: Schema.String,
  message: Schema.String
}) {}

export const FetchError = Schema.Union([Timeout, HttpError, NetworkError, DecodeError])
export type FetchError = typeof FetchError.Type
