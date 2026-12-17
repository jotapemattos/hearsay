import type { StatusPage } from "#domain/Provider"
import type { Indicator, ReportedStatus } from "#domain/ReportedStatus"
import { Context, DateTime, Effect, Layer, Schema } from "effect"
import { HttpClient } from "effect/http"
import { base, readJson } from "../../http/readJson.ts"
import { describe } from "./describe.ts"
import type { StatusReporter } from "./StatusReporter.ts"

// Instatus's `/summary.json`: the page's state and what's going on now.
// It lists no components and no timestamp of its own.
const SummaryJson = Schema.Struct({
  page: Schema.Struct({ status: Schema.Literals(["UP", "HASISSUES", "UNDERMAINTENANCE"]) }),
  activeIncidents: Schema.Array(Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    started: Schema.DateTimeUtcFromString,
    status: Schema.String,
    // MAJOROUTAGE, PARTIALOUTAGE, DEGRADEDPERFORMANCE…
    impact: Schema.String,
    url: Schema.optionalKey(Schema.String)
  })).pipe(Schema.withDecodingDefaultKey(Effect.succeed([])))
})
type SummaryJson = typeof SummaryJson.Type

const indicatorOf = (summary: SummaryJson): Indicator =>
  summary.page.status === "UP"
    ? "none"
    : summary.page.status === "UNDERMAINTENANCE"
    ? "maintenance"
    : summary.activeIncidents.some(({ impact }) => impact === "MAJOROUTAGE")
    ? "major"
    : "minor"

export const instatusSummaryUrl = (page: StatusPage) => `${base(page.statusUrl)}/summary.json`

// The source for pages hosted on Instatus.
export class InstatusSource extends Context.Service<InstatusSource, StatusReporter>()(
  "hearsay/status/InstatusSource"
) {
  static readonly layer = Layer.effect(
    InstatusSource,
    Effect.gen(function*() {
      const client = yield* HttpClient.HttpClient
      const reported = Effect.fn("InstatusSource.reported")(function*(page: StatusPage) {
        const summary = yield* readJson(client, instatusSummaryUrl(page), SummaryJson)
        const indicator = indicatorOf(summary)
        return {
          indicator,
          description: describe(indicator),
          components: [],
          incidents: summary.activeIncidents.map((incident) => ({
            id: incident.id,
            name: incident.name,
            status: incident.status.toLowerCase(),
            impact: incident.impact.toLowerCase(),
            url: incident.url ?? null,
            updatedAt: incident.started,
            latestUpdate: null
          })),
          // The page has no timestamp: it's as of now.
          updatedAt: yield* DateTime.now
        } satisfies ReportedStatus
      })
      return InstatusSource.of({ reported })
    })
  )
}
