import { DecodeError } from "#domain/FetchError"
import type { StatusPage } from "#domain/Provider"
import type { ComponentStatus, Incident, Indicator, ReportedStatus } from "#domain/ReportedStatus"
import { Array, Context, DateTime, Effect, Layer, Order, Schema } from "effect"
import { HttpClient } from "effect/http"
import { readJson } from "../../http/readJson.ts"
import { describe } from "./describe.ts"
import type { StatusReporter } from "./StatusReporter.ts"

// What's going on, on the page, a service or an incident: nothing (null),
// an incident, or maintenance ("scheduled").
const IncidentType = Schema.NullOr(Schema.Literals(["minor", "major", "scheduled"]))
type IncidentType = typeof IncidentType.Type

const Service = Schema.Struct({
  id: Schema.Number,
  name: Schema.String,
  current_incident_type: IncidentType
})

const Update = Schema.Struct({
  // investigating, issue, monitoring, resolved, update…
  type: Schema.String,
  description: Schema.NullOr(Schema.String),
  posted_at: Schema.DateTimeUtcFromString
})

// Statuspal's `summary` for one page: its services (and their children,
// one level is all a page shows) and the incidents in progress.
const SummaryJson = Schema.Struct({
  current_status_type: IncidentType,
  services: Schema.Array(Schema.Struct({
    ...Service.fields,
    children: Schema.Array(Service).pipe(Schema.withDecodingDefaultKey(Effect.succeed([])))
  })),
  incidents: Schema.Array(Schema.Struct({
    id: Schema.Number,
    title: Schema.String,
    type: Schema.Literals(["minor", "major", "scheduled"]),
    starts_at: Schema.DateTimeUtcFromString,
    url: Schema.optionalKey(Schema.NullOr(Schema.String)),
    updates: Schema.Array(Update).pipe(Schema.withDecodingDefaultKey(Effect.succeed([])))
  }))
})

const indicatorOf = (type: IncidentType): Indicator =>
  type === null ? "none" : type === "scheduled" ? "maintenance" : type

const componentStatus = (type: IncidentType): ComponentStatus =>
  type === null
    ? "operational"
    : type === "scheduled"
    ? "under_maintenance"
    : type === "minor"
    ? "partial_outage"
    : "major_outage"

const newestFirst = Order.flip(Order.mapInput(DateTime.Order, (update: typeof Update.Type) => update.posted_at))

// Statuspal's API is keyed by the page's subdomain, which only its own
// addresses show: https://acme.statuspal.io reads
// https://statuspal.io/api/v2/status_pages/acme/summary, and `.eu` pages
// read from statuspal.eu. A page on its own domain can't be found this way.
export const statuspalSummaryUrl = (page: StatusPage): string | undefined => {
  const match = URL.parse(page.statusUrl)?.hostname.match(/^([a-z0-9-]+)\.(statuspal\.(?:io|eu))$/u)
  return match?.[1] === undefined || match[2] === undefined
    ? undefined
    : `https://${match[2]}/api/v2/status_pages/${match[1]}/summary`
}

// The source for pages hosted on Statuspal.
export class StatuspalSource extends Context.Service<StatuspalSource, StatusReporter>()(
  "hearsay/status/StatuspalSource"
) {
  static readonly layer = Layer.effect(
    StatuspalSource,
    Effect.gen(function*() {
      const client = yield* HttpClient.HttpClient
      const reported = Effect.fn("StatuspalSource.reported")(function*(page: StatusPage) {
        const url = statuspalSummaryUrl(page)
        if (url === undefined) {
          return yield* new DecodeError({ url: page.statusUrl, message: "Not an address of a page hosted on Statuspal" })
        }
        const summary = yield* readJson(client, url, SummaryJson)
        const indicator = indicatorOf(summary.current_status_type)
        return {
          indicator,
          description: describe(indicator),
          components: summary.services.flatMap((service) => [service, ...service.children]).map((service) => ({
            id: String(service.id),
            name: service.name,
            status: componentStatus(service.current_incident_type)
          })),
          incidents: summary.incidents.map((incident): Incident => {
            const latest = Array.sort(incident.updates, newestFirst)[0]
            return {
              id: String(incident.id),
              name: incident.title,
              status: latest?.type ?? "investigating",
              impact: incident.type === "scheduled" ? "maintenance" : incident.type,
              url: incident.url ?? null,
              updatedAt: latest?.posted_at ?? incident.starts_at,
              latestUpdate: latest === undefined
                ? null
                : { status: latest.type, body: latest.description ?? "", createdAt: latest.posted_at }
            }
          }),
          // The summary has no timestamp of its own: it's as of now.
          updatedAt: yield* DateTime.now
        } satisfies ReportedStatus
      })
      return StatuspalSource.of({ reported })
    })
  )
}
