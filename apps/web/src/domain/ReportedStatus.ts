import { Schema } from "effect"

// What a vendor claims about itself: the "hearsay". Every StatusSource decodes
// its own wire format into this shape, so the UI never sees a vendor format.

export const Indicator = Schema.Literals([
  "none",
  "minor",
  "major",
  "critical",
  "maintenance"
])
export type Indicator = typeof Indicator.Type

export const ComponentStatus = Schema.Literals([
  "operational",
  "degraded_performance",
  "partial_outage",
  "major_outage",
  "under_maintenance"
])
export type ComponentStatus = typeof ComponentStatus.Type

export const ServiceComponent = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  status: ComponentStatus
})
export type ServiceComponent = typeof ServiceComponent.Type

export const IncidentUpdate = Schema.Struct({
  status: Schema.String,
  body: Schema.String,
  // `DateTimeUtcFromString` keeps the type a `DateTime.Utc` while the
  // encoded form, used for history and hydration, stays an ISO string.
  createdAt: Schema.DateTimeUtcFromString
})
export type IncidentUpdate = typeof IncidentUpdate.Type

export const Incident = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  status: Schema.String,
  impact: Schema.String,
  url: Schema.NullOr(Schema.String),
  updatedAt: Schema.DateTimeUtcFromString,
  latestUpdate: Schema.NullOr(IncidentUpdate)
})
export type Incident = typeof Incident.Type

export const ReportedStatus = Schema.Struct({
  indicator: Indicator,
  description: Schema.String,
  components: Schema.Array(ServiceComponent),
  incidents: Schema.Array(Incident),
  updatedAt: Schema.DateTimeUtcFromString
})
export type ReportedStatus = typeof ReportedStatus.Type
