import type { StatusPage } from "#domain/Provider"
import { ComponentStatus, Indicator, type ReportedStatus } from "#domain/ReportedStatus"
import { Context, Effect, Layer, Schema } from "effect"
import { HttpClient } from "effect/http"
import { base, readJson } from "../../http/readJson.ts"
import type { StatusReporter } from "./StatusReporter.ts"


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

export const summaryUrl = (page: StatusPage): string =>
  `${base(page.statusUrl)}/api/v2/summary.json`

// The source for providers whose page is hosted on Atlassian Statuspage,
// which covers most of them (GitHub, Vercel, Cloudflare, npm…).
export class StatuspageSource extends Context.Service<StatuspageSource, StatusReporter>()(
  "hearsay/status/StatuspageSource"
) {
  static readonly layer = Layer.effect(
    StatuspageSource,
    Effect.gen(function*() {
      const client = yield* HttpClient.HttpClient
      const reported = Effect.fn("StatuspageSource.reported")(function*(page: StatusPage) {
        return toReportedStatus(yield* readJson(client, summaryUrl(page), SummaryJson))
      })

      return StatuspageSource.of({ reported })
    })
  )
}
