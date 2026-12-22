import { DecodeError, type FetchError, HttpError, NetworkError, Timeout } from "#domain/FetchError"
import type { Provider } from "#domain/Provider"
import type { ProbeResult, ReportSample } from "#domain/Observation"
import type { ComponentStatus, Incident, ReportedStatus } from "#domain/ReportedStatus"
import { DateTime, Effect } from "effect"
import { ProbeAnswer } from "../probes/services/Prober.ts"

// Data built to break the layout: very long names and hosts, non-Latin text,
// emoji, four-digit counts, every error tag and a row that never loads.
// Shown with the dev toggle; tests render it too (milestone 5).

const at = DateTime.makeUnsafe("2026-12-16T09:30:00Z")

const provider = (id: string, name: string, group: string, statusUrl: string): Provider => ({
  id,
  name,
  group,
  kind: "statuspage",
  statusUrl,
  probeUrl: `https://${id}.probe.example`
})

const probeUrl = (id: string) => `https://${id}.probe.example`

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
  provider("silent", "Silent Co", "work", "https://status.silent.example"),
  provider("zero-uptime", "Zero Uptime Co", "work", "https://status.zero.example"),
  provider("hidden", "Hidden Status Co", "work", "https://status.hidden.example"),
  provider("went-dark", "Went Dark Co", "work", "https://status.dark.example"),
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

// Written by provider id, served by status page URL. "never-loads" is
// missing on purpose: the fixture source never answers it, so its row stays
// a skeleton.
const answersById: ReadonlyMap<string, Effect.Effect<ReportedStatus, FetchError>> = new Map([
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
  ["silent", succeed(ok)],
  ["zero-uptime", succeed(ok)],
  ["hidden", succeed(ok)],
  ["went-dark", succeed(ok)],
  ["timeout", fail(new Timeout({ url: "https://status.slow.example/api/v2/summary.json", afterMillis: 10_000 }))],
  ["http-error", fail(new HttpError({ url: "https://status.broken.example/api/v2/summary.json", status: 503 }))],
  ["network-error", fail(new NetworkError({ url: "https://status.unreachable.example/api/v2/summary.json", message: "Failed to fetch" }))],
  ["decode-error", fail(new DecodeError({ url: "https://status.moved.example/api/v2/summary.json", message: "Expected an object" }))]
])

const statusUrlOf = (id: string): string => worstCaseProviders.find((provider) => provider.id === id)?.statusUrl ?? id

export const worstCaseAnswers: ReadonlyMap<string, Effect.Effect<ReportedStatus, FetchError>> = new Map(
  [...answersById].map(([id, answer]) => [statusUrlOf(id), answer])
)

// What each probe answers with from now on, keyed by probe URL.
const timedOut = (id: string) => new Timeout({ url: probeUrl(id), afterMillis: 10_000 })

export const worstCaseProbeAnswers: ReadonlyMap<string, Effect.Effect<ProbeAnswer, FetchError>> = new Map<
  string,
  Effect.Effect<ProbeAnswer, FetchError>
>([
  ...worstCaseProviders
    .filter(({ id }) => !["silent", "zero-uptime", "never-loads", "huge-counts", "hidden", "went-dark"].includes(id))
    .map(({ id }) => [probeUrl(id), Effect.succeed(ProbeAnswer.Read({ status: 200, latencyMillis: 120 }))] as const),
  [probeUrl("huge-counts"), Effect.succeed(ProbeAnswer.Read({ status: 200, latencyMillis: 98_765 }))],
  [probeUrl("hidden"), Effect.succeed(ProbeAnswer.Hidden({ latencyMillis: 140 }))],
  [probeUrl("went-dark"), Effect.succeed(ProbeAnswer.Hidden({ latencyMillis: 1_400 }))],
  [probeUrl("silent"), Effect.fail(new HttpError({ url: probeUrl("silent"), status: 503 }))],
  [probeUrl("zero-uptime"), Effect.fail(timedOut("zero-uptime"))]
])

// Nineteen samples already recorded per provider, so sparklines and
// timelines are full the moment the fixture opens. The first live sample
// makes twenty.
const seedLength = 19
const seedAt = (i: number) => DateTime.subtract(at, { seconds: 30 * (seedLength - i) })

const seedProbes = (id: string): ReadonlyArray<ProbeResult> =>
  Array.from({ length: seedLength }, (_, i): ProbeResult => {
    const when = seedAt(i)
    switch (id) {
      case "zero-uptime":
        return { _tag: "ProbeFailed", at: when, error: timedOut(id) }
      case "silent":
        // Fine at first, then failing: the silent outage starts mid-timeline.
        return i < 12
          ? { _tag: "ProbeOk", at: when, latencyMillis: 90 + (i % 4) * 10, status: 200 }
          : { _tag: "ProbeFailed", at: when, error: new HttpError({ url: probeUrl(id), status: 503 }) }
      case "hidden":
        // Never readable, with one timeout: a hidden status can still fail.
        return i === 5
          ? { _tag: "ProbeFailed", at: when, error: timedOut(id) }
          : { _tag: "ProbeReachable", at: when, latencyMillis: 90 + ((i * 41) % 110) }
      case "went-dark":
        // Readable, then a real error, then answers it won't let us read.
        return i < 11
          ? { _tag: "ProbeOk", at: when, latencyMillis: 100 + ((i * 29) % 80), status: 200 }
          : i === 11
          ? { _tag: "ProbeFailed", at: when, error: new HttpError({ url: probeUrl(id), status: 503 }) }
          : { _tag: "ProbeReachable", at: when, latencyMillis: 900 + i * 25, lastReadAt: seedAt(11) }
      case "huge-counts":
        return { _tag: "ProbeOk", at: when, latencyMillis: 60_000 + i * 2_000, status: 200 }
      default:
        // A jagged but healthy line, with one failure in the middle.
        return i === 9
          ? { _tag: "ProbeFailed", at: when, error: new NetworkError({ url: probeUrl(id), message: "Failed to fetch" }) }
          : { _tag: "ProbeOk", at: when, latencyMillis: 80 + ((i * 37) % 90), status: i % 6 === 0 ? 401 : 200 }
    }
  })

const seedReported = (id: string): ReadonlyArray<ReportSample> => {
  const answer = answersById.get(id)
  if (id !== "outage" || answer === undefined) return []
  // Outage Co escalates: operational, then minor, then the current outage.
  return Array.from({ length: seedLength }, (_, i): ReportSample => ({
    _tag: "Reported",
    at: seedAt(i),
    status: i < 8
      ? ok
      : i < 14
      ? { ...ok, indicator: "minor", description: "Minor Service Outage" }
      : { ...ok, indicator: "major", description: "Partial System Outage" }
  }))
}

// Timelines are kept by URL, like the live ones.
export const worstCaseSeed = {
  probes: new Map(
    worstCaseProviders.filter(({ id }) => id !== "never-loads").map(({ id }) => [probeUrl(id), seedProbes(id)])
  ),
  reported: new Map([[statusUrlOf("outage"), seedReported("outage")]])
}
