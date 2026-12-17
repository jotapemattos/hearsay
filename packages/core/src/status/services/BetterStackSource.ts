import type { StatusPage } from "#domain/Provider"
import type { ComponentStatus, Incident, Indicator, ReportedStatus } from "#domain/ReportedStatus"
import { Context, Effect, Layer, Schema } from "effect"
import { HttpClient } from "effect/http"
import { base, readJson } from "../../http/readJson.ts"
import { describe } from "./describe.ts"
import type { StatusReporter } from "./StatusReporter.ts"

const State = Schema.Literals(["operational", "degraded", "downtime", "maintenance"])
type State = typeof State.Type

// The parts of Better Stack's `/index.json` (JSON:API) we read: the page's
// overall state, and among the included records its monitors and reports.
// Other included records (sections, updates) are skipped.
const Resource = Schema.Struct({
  type: Schema.Literal("status_page_resource"),
  id: Schema.String,
  attributes: Schema.Struct({ public_name: Schema.String, status: Schema.String })
})
const Report = Schema.Struct({
  type: Schema.Literal("status_report"),
  id: Schema.String,
  attributes: Schema.Struct({
    title: Schema.String,
    report_type: Schema.String,
    starts_at: Schema.DateTimeUtcFromString,
    aggregate_state: Schema.String
  })
})
const Other = Schema.Struct({ type: Schema.String })

const IndexJson = Schema.Struct({
  data: Schema.Struct({
    attributes: Schema.Struct({ aggregate_state: State, updated_at: Schema.DateTimeUtcFromString })
  }),
  included: Schema.Array(Schema.Union([Resource, Report, Other])).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  )
})

const indicators = {
  operational: "none",
  degraded: "minor",
  downtime: "major",
  maintenance: "maintenance"
} satisfies Record<State, Indicator>

const componentStatus = (status: string): ComponentStatus =>
  status === "degraded"
    ? "degraded_performance"
    : status === "downtime"
    ? "major_outage"
    : status === "maintenance"
    ? "under_maintenance"
    : "operational"

const isResource = Schema.is(Resource)
const isReport = Schema.is(Report)

export const betterStackIndexUrl = (page: StatusPage) => `${base(page.statusUrl)}/index.json`

// The source for pages hosted on Better Stack (formerly Better Uptime).
export class BetterStackSource extends Context.Service<BetterStackSource, StatusReporter>()(
  "hearsay/status/BetterStackSource"
) {
  static readonly layer = Layer.effect(
    BetterStackSource,
    Effect.gen(function*() {
      const client = yield* HttpClient.HttpClient
      const reported = Effect.fn("BetterStackSource.reported")(function*(page: StatusPage) {
        const index = yield* readJson(client, betterStackIndexUrl(page), IndexJson)
        const indicator = indicators[index.data.attributes.aggregate_state]
        return {
          indicator,
          description: describe(indicator),
          components: index.included.filter(isResource).map((resource) => ({
            id: resource.id,
            name: resource.attributes.public_name,
            status: componentStatus(resource.attributes.status)
          })),
          // Reports stay listed after they're resolved: only open ones count.
          incidents: index.included.filter(isReport)
            .filter((report) => report.attributes.aggregate_state !== "resolved")
            .map((report): Incident => ({
              id: report.id,
              name: report.attributes.title,
              status: report.attributes.aggregate_state,
              impact: report.attributes.report_type === "maintenance" ? "maintenance" : report.attributes.aggregate_state,
              url: null,
              updatedAt: report.attributes.starts_at,
              latestUpdate: null
            })),
          updatedAt: index.data.attributes.updated_at
        } satisfies ReportedStatus
      })
      return BetterStackSource.of({ reported })
    })
  )
}
