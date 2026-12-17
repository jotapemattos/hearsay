import type { StatusPage } from "#domain/Provider"
import type { ComponentStatus, Indicator, ReportedStatus } from "#domain/ReportedStatus"
import { Array, Context, DateTime, Effect, Layer, Option, Schema } from "effect"
import { HttpClient } from "effect/http"
import { base, readJson } from "../../http/readJson.ts"
import { describe } from "./describe.ts"
import type { StatusReporter } from "./StatusReporter.ts"

// Cachet, the self-hosted status page, v2 API. Statuses are numbers:
// components 1 operational to 4 major outage, incidents 1 investigating to
// 4 fixed. Dates are "2026-12-17 00:30:02", in the server's zone, read as UTC.
const ComponentsJson = Schema.Struct({
  meta: Schema.Struct({ pagination: Schema.Struct({ total: Schema.Number }) }),
  data: Schema.Array(Schema.Struct({
    id: Schema.Number,
    name: Schema.String,
    status: Schema.Number,
    enabled: Schema.optionalKey(Schema.Boolean),
    updated_at: Schema.String
  }))
})

const IncidentsJson = Schema.Struct({
  data: Schema.Array(Schema.Struct({
    id: Schema.Number,
    name: Schema.String,
    status: Schema.Number,
    human_status: Schema.optionalKey(Schema.String),
    permalink: Schema.optionalKey(Schema.NullOr(Schema.String)),
    updated_at: Schema.String
  }))
})

const fixed = 4

const componentStatus = (status: number): ComponentStatus =>
  status === 2 ? "degraded_performance" : status === 3 ? "partial_outage" : status === 4 ? "major_outage" : "operational"

const indicatorOf = (worst: number): Indicator => worst >= 4 ? "major" : worst >= 2 ? "minor" : "none"

const dateOf = (value: string) =>
  DateTime.make(/[zZ]|[+-]\d\d:?\d\d$/u.test(value) ? value : `${value.replace(" ", "T")}Z`)

export const cachetComponentsUrl = (page: StatusPage) => `${base(page.statusUrl)}/api/v1/components?per_page=100`
export const cachetIncidentsUrl = (page: StatusPage) =>
  `${base(page.statusUrl)}/api/v1/incidents?per_page=20&sort=id&order=desc`

export class CachetSource extends Context.Service<CachetSource, StatusReporter>()(
  "hearsay/status/CachetSource"
) {
  static readonly layer = Layer.effect(
    CachetSource,
    Effect.gen(function*() {
      const client = yield* HttpClient.HttpClient
      const reported = Effect.fn("CachetSource.reported")(function*(page: StatusPage) {
        const [components, incidents] = yield* Effect.all([
          readJson(client, cachetComponentsUrl(page), ComponentsJson),
          readJson(client, cachetIncidentsUrl(page), IncidentsJson)
        ], { concurrency: 2 })
        const shown = components.data.filter(({ enabled }) => enabled !== false)
        const indicator = indicatorOf(Math.max(0, ...shown.map(({ status }) => status)))
        const now = yield* DateTime.now
        const dates = Array.getSomes(shown.map(({ updated_at }) => dateOf(updated_at)))
        return {
          indicator,
          description: describe(indicator),
          components: shown.map((component) => ({
            id: String(component.id),
            name: component.name,
            status: componentStatus(component.status)
          })),
          incidents: incidents.data.filter(({ status }) => status !== fixed).map((incident) => ({
            id: String(incident.id),
            name: incident.name,
            status: incident.human_status?.toLowerCase() ?? "investigating",
            impact: "unknown",
            url: incident.permalink ?? null,
            updatedAt: Option.getOrElse(dateOf(incident.updated_at), () => now),
            latestUpdate: null
          })),
          updatedAt: dates.length === 0 ? now : dates.reduce((a, b) => DateTime.max(a, b))
        } satisfies ReportedStatus
      })
      return CachetSource.of({ reported })
    })
  )
}
