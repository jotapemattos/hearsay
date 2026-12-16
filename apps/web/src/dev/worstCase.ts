import { DecodeError, type FetchError, HttpError, NetworkError, Timeout } from "#domain/FetchError"
import type { Provider } from "#domain/Provider"
import type { ComponentStatus, Incident, ReportedStatus } from "#domain/ReportedStatus"
import { DateTime, Effect } from "effect"

// Data built to break the layout: very long names and hosts, non-Latin text,
// emoji, four-digit counts, every error tag and a row that never loads.
// Shown with the dev toggle; tests render it too (milestone 5).

const at = DateTime.makeUnsafe("2026-12-16T09:30:00Z")

const provider = (id: string, name: string, group: string, statusUrl: string): Provider => ({
  id,
  name,
  group,
  kind: "statuspage",
  statusUrl
})

const longGroup = "infrastructure that the whole company quietly depends on every single day"

export const worstCaseProviders: ReadonlyArray<Provider> = [
  provider(
    "long-name",
    "Extremely Long Provider Name Incorporated International Holdings Limited",
    longGroup,
    "https://status.an-unreasonably-long-subdomain.of-an-even-longer-domain-name.example.com"
  ),
  provider("japanese", "さくらインターネット 稼働状況", longGroup, "https://help.sakura.ad.jp"),
  provider("emoji", "🚀 Rocket Deploys 🔥", longGroup, "https://status.rocket.example"),
  provider("huge-counts", "Mega Cloud", longGroup, "https://status.megacloud.example"),
  provider("outage", "Outage Co", "work", "https://status.outage.example"),
  provider("maintenance", "Maintenance Co", "work", "https://status.maintenance.example"),
  provider("timeout", "Slow Status Page", "failures", "https://status.slow.example"),
  provider("http-error", "Broken Status Page", "failures", "https://status.broken.example"),
  provider("network-error", "Unreachable Status Page", "failures", "https://status.unreachable.example"),
  provider("decode-error", "Moved Status Page", "failures", "https://status.moved.example"),
  provider("never-loads", "Still Loading Forever", "failures", "https://status.forever.example")
]

const components = (total: number, affected: number, status: ComponentStatus) =>
  Array.from({ length: total }, (_, i) => ({
    id: `c${i}`,
    name: `Component ${i}`,
    status: i < affected ? status : ("operational" as const)
  }))

const incident = (id: string, name: string): Incident => ({
  id,
  name,
  status: "investigating",
  impact: "major",
  url: null,
  updatedAt: at,
  latestUpdate: { status: "investigating", body: "We are looking into it.", createdAt: at }
})

const ok: ReportedStatus = {
  indicator: "none",
  description: "All Systems Operational",
  components: components(12, 0, "operational"),
  incidents: [],
  updatedAt: at
}

const succeed = (status: ReportedStatus): Effect.Effect<ReportedStatus, FetchError> =>
  Effect.succeed(status)

const fail = (error: FetchError): Effect.Effect<ReportedStatus, FetchError> => Effect.fail(error)

// Keyed by provider id. "never-loads" is missing on purpose: the fixture
// source never answers it, so its row stays a skeleton.
export const worstCaseAnswers: ReadonlyMap<string, Effect.Effect<ReportedStatus, FetchError>> = new Map([
  ["long-name", succeed({
    ...ok,
    indicator: "minor",
    description:
      "Partially Degraded Service in the Asia-Pacific region affecting deployments, builds, and everything else downstream of them",
    components: components(48, 7, "degraded_performance")
  })],
  ["japanese", succeed({ ...ok, description: "すべてのシステムは正常に稼働しています" })],
  ["emoji", succeed({ ...ok, description: "All Systems Operational ✅" })],
  ["huge-counts", succeed({
    ...ok,
    indicator: "critical",
    description: "Major System Outage",
    components: components(1234, 1001, "major_outage"),
    incidents: Array.from({ length: 1048 }, (_, i) => incident(`i${i}`, `Incident ${i}`))
  })],
  ["outage", succeed({
    ...ok,
    indicator: "major",
    description: "Partial System Outage",
    components: components(9, 1, "partial_outage"),
    incidents: [
      incident(
        "long-title",
        "Elevated error rates and increased latency for API requests, webhooks, dashboard sign-ins and scheduled jobs across all regions"
      )
    ]
  })],
  ["maintenance", succeed({ ...ok, indicator: "maintenance", description: "Service Under Maintenance" })],
  ["timeout", fail(new Timeout({ url: "https://status.slow.example/api/v2/summary.json", afterMillis: 10_000 }))],
  ["http-error", fail(new HttpError({ url: "https://status.broken.example/api/v2/summary.json", status: 503 }))],
  ["network-error", fail(new NetworkError({ url: "https://status.unreachable.example/api/v2/summary.json", message: "Failed to fetch" }))],
  ["decode-error", fail(new DecodeError({ url: "https://status.moved.example/api/v2/summary.json", message: "Expected an object" }))]
])
