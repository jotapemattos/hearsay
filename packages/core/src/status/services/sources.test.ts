import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, type Schema } from "effect"
import { FakeNetwork, json, summary } from "../../testing/FakeNetwork.ts"
import { StatusSource } from "./StatusSource.ts"

const statusUrl = "https://status.example.com"

// Trimmed copies of what each platform answered on 2026-12-16.
const instatus = (status: string, activeIncidents: ReadonlyArray<Schema.Json> = []): Schema.Json => ({
  page: { name: "Example", url: statusUrl, status },
  activeIncidents
})

const betterStack = (state: string): Schema.Json => ({
  data: {
    id: "1",
    type: "status_page",
    attributes: { company_name: "Example", aggregate_state: state, updated_at: "2026-12-01T10:03:27.371Z" }
  },
  included: [
    { id: "s1", type: "status_page_section", attributes: { name: "Core", position: 0 } },
    { id: "r1", type: "status_page_resource", attributes: { public_name: "API", status: "operational" } },
    { id: "r2", type: "status_page_resource", attributes: { public_name: "Dashboard", status: "degraded" } },
    {
      id: "p1",
      type: "status_report",
      attributes: {
        title: "Dashboard is slow",
        report_type: "manual",
        starts_at: "2026-12-16T13:48:00.000Z",
        aggregate_state: "degraded"
      }
    },
    {
      id: "p2",
      type: "status_report",
      attributes: {
        title: "Old outage",
        report_type: "manual",
        starts_at: "2026-11-02T13:48:00.000Z",
        aggregate_state: "resolved"
      }
    }
  ]
})

const cachetComponents = {
  meta: { pagination: { total: 2 } },
  data: [
    { id: 1, name: "API", status: 1, enabled: true, updated_at: "2026-12-17 00:30:02" },
    { id: 2, name: "Website", status: 4, enabled: true, updated_at: "2026-12-17 00:40:00" }
  ]
}
const cachetIncidents = {
  data: [
    { id: 2, name: "Website is down", status: 1, human_status: "Investigating", updated_at: "2026-12-17 00:41:00" },
    { id: 1, name: "Fixed earlier", status: 4, human_status: "Fixed", updated_at: "2026-12-16 10:00:00" }
  ]
}

// A network where only the given paths of the page answer; everything
// else is a 404, as on a real page of another platform.
type Site = Readonly<Record<string, Schema.Json>>

const site = (paths: Site) =>
  FakeNetwork.layer((url) => {
    const body = paths[url.pathname]
    return body === undefined ? json({ error: "Not Found" }, 404) : json(body)
  })

const withSource = (paths: Site) =>
  Effect.provide(StatusSource.layerLive.pipe(Layer.provideMerge(site(paths))))

describe("StatusSource", () => {
  it.effect("reads an Instatus page", () =>
    Effect.gen(function*() {
      const source = yield* StatusSource
      const up = yield* source.reported({ kind: "instatus", statusUrl })
      assert.strictEqual(up.indicator, "none")
      assert.strictEqual(up.description, "All Systems Operational")
    }).pipe(withSource({ "/summary.json": instatus("UP") })))

  it.effect("rates an Instatus page by its worst active incident", () =>
    Effect.gen(function*() {
      const status = yield* (yield* StatusSource).reported({ kind: "instatus", statusUrl })
      assert.strictEqual(status.indicator, "major")
      assert.deepStrictEqual(status.incidents.map(({ name, impact }) => [name, impact]), [["API down", "majoroutage"]])
    }).pipe(withSource({
      "/summary.json": instatus("HASISSUES", [
        { id: "i1", name: "API down", started: "2026-12-16T10:00:00.000Z", status: "INVESTIGATING", impact: "MAJOROUTAGE" }
      ])
    })))

  it.effect("reads a Better Stack page, with only its open reports", () =>
    Effect.gen(function*() {
      const status = yield* (yield* StatusSource).reported({ kind: "betterstack", statusUrl })
      assert.strictEqual(status.indicator, "minor")
      assert.deepStrictEqual(status.components.map(({ name, status }) => [name, status]), [
        ["API", "operational"],
        ["Dashboard", "degraded_performance"]
      ])
      assert.deepStrictEqual(status.incidents.map(({ name }) => name), ["Dashboard is slow"])
    }).pipe(withSource({ "/index.json": betterStack("degraded") })))

  it.effect("reads a Cachet page, rated by its worst component", () =>
    Effect.gen(function*() {
      const status = yield* (yield* StatusSource).reported({ kind: "cachet", statusUrl })
      assert.strictEqual(status.indicator, "major")
      assert.deepStrictEqual(status.components.map(({ status }) => status), ["operational", "major_outage"])
      assert.deepStrictEqual(status.incidents.map(({ name, status }) => [name, status]), [["Website is down", "investigating"]])
      assert.strictEqual(status.updatedAt.toJSON(), "2026-12-17T00:40:00.000Z")
    }).pipe(withSource({ "/api/v1/components": cachetComponents, "/api/v1/incidents": cachetIncidents })))

  describe("detect", () => {
    const detected = (paths: Site) =>
      Effect.gen(function*() {
        return yield* (yield* StatusSource).detect(statusUrl)
      }).pipe(withSource(paths))

    it.effect("tells each platform by the API it answers", () =>
      Effect.gen(function*() {
        assert.strictEqual(yield* detected({ "/api/v2/summary.json": summary() }), "statuspage")
        assert.strictEqual(yield* detected({ "/index.json": betterStack("operational") }), "betterstack")
        assert.strictEqual(yield* detected({ "/summary.json": instatus("UP") }), "instatus")
        assert.strictEqual(
          yield* detected({ "/api/v1/components": cachetComponents, "/api/v1/incidents": cachetIncidents }),
          "cachet"
        )
      }))

    // status.openbot.run: a page of its own, with HTML at every path.
    it.effect("refuses a page on no platform it reads", () =>
      Effect.gen(function*() {
        const error = yield* Effect.flip(detected({}))
        assert.strictEqual(error._tag, "UnreadableStatusPage")
      }))

    it.effect("says it can't tell when the page is unreachable", () =>
      Effect.gen(function*() {
        yield* (yield* FakeNetwork).setOnline(false)
        const error = yield* Effect.flip((yield* StatusSource).detect(statusUrl))
        assert.strictEqual(error._tag, "UnreachableStatusPage")
      }).pipe(withSource({ "/api/v2/summary.json": summary() })))

    // status.instatus.com redirects to instat.us without CORS headers: the
    // page loads, but every read of its API fails like no connection.
    it.effect("tells a page a browser may not read from one it can't reach", () =>
      Effect.gen(function*() {
        const error = yield* Effect.flip((yield* StatusSource).detect(statusUrl))
        assert.strictEqual(error._tag, "BlockedStatusPage")
      }).pipe(Effect.provide(StatusSource.layerLive.pipe(Layer.provideMerge(FakeNetwork.layer((url) =>
        url.pathname === "/" ? new Response("<html></html>") : "refused"
      ))))))
  })
})
