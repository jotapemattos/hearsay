import { DecodeError, type FetchError, HttpError, NetworkError, Timeout } from "#domain/FetchError"
import type { Provider } from "#domain/Provider"
import { ComponentStatus, Indicator, type ReportedStatus } from "#domain/ReportedStatus"
import { type Cause, Context, Duration, Effect, Layer, Match, Schema } from "effect"
import { HttpClient, type HttpClientError, HttpClientResponse } from "effect/http"
import type { StatusReporter } from "./StatusReporter.ts"

const timeout = Duration.seconds(10)

// The parts of Atlassian Statuspage's `/api/v2/summary.json` we read. A Struct
// ignores keys it doesn't list, so new fields in the API don't break decoding.
// Some hosts imitate this API and leave keys out (incident.io, used by
// status.openai.com, has no `incidents` or `group`): those get defaults.
const SummaryJson = Schema.Struct({
  page: Schema.Struct({ updated_at: Schema.DateTimeUtcFromString }),
  status: Schema.Struct({ indicator: Indicator, description: Schema.String }),
  components: Schema.Array(Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    status: ComponentStatus,
    // A group component only aggregates its members, which are listed too.
    group: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false)))
  })),
  incidents: Schema.Array(Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    status: Schema.String,
    impact: Schema.String,
    shortlink: Schema.optionalKey(Schema.NullOr(Schema.String)),
    updated_at: Schema.DateTimeUtcFromString,
    // Newest first.
    incident_updates: Schema.Array(Schema.Struct({
      status: Schema.String,
      body: Schema.String,
      created_at: Schema.DateTimeUtcFromString
    }))
  })).pipe(Schema.withDecodingDefaultKey(Effect.succeed([])))
})
type SummaryJson = typeof SummaryJson.Type

const toReportedStatus = (summary: SummaryJson): ReportedStatus => ({
  indicator: summary.status.indicator,
  description: summary.status.description,
  components: summary.components
    .filter((component) => !component.group)
    .map(({ id, name, status }) => ({ id, name, status })),
  incidents: summary.incidents.map((incident) => {
    const latest = incident.incident_updates[0]
    return {
      id: incident.id,
      name: incident.name,
      status: incident.status,
      impact: incident.impact,
      url: incident.shortlink ?? null,
      updatedAt: incident.updated_at,
      latestUpdate: latest === undefined
        ? null
        : { status: latest.status, body: latest.body, createdAt: latest.created_at }
    }
  }),
  updatedAt: summary.page.updated_at
})

// Folds the errors of the HTTP client, the decoder and the timeout into
// our four. `Match.valueTags` is exhaustive: a new upstream error is a type
// error here rather than an unhandled case at runtime.
const toFetchError = (url: string) =>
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

export const summaryUrl = (provider: Provider): string =>
  `${provider.statusUrl.replace(/\/+$/u, "")}/api/v2/summary.json`

// The source for providers whose page is hosted on Atlassian Statuspage,
// which covers most of them (GitHub, Vercel, Cloudflare, npm…).
export class StatuspageSource extends Context.Service<StatuspageSource, StatusReporter>()(
  "hearsay/status/StatuspageSource"
) {
  static readonly layer = Layer.effect(
    StatuspageSource,
    Effect.gen(function*() {
      const client = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk)

      const reported = Effect.fn("StatuspageSource.reported")(function*(provider: Provider) {
        const url = summaryUrl(provider)
        return yield* client.get(url).pipe(
          Effect.flatMap(HttpClientResponse.schemaBodyJson(SummaryJson)),
          Effect.timeout(timeout),
          Effect.map(toReportedStatus),
          Effect.mapError(toFetchError(url)),
          // No `b3`/`traceparent` headers to third parties. Custom headers
          // make the browser send a CORS preflight, and pages that don't
          // allow them (status.openai.com) then fail as a network error.
          Effect.provideService(HttpClient.TracerPropagationEnabled, false)
        )
      })

      return StatuspageSource.of({ reported })
    })
  )
}
