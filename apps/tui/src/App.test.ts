import { OpenTuiPlay, TestOpenTuiEvents } from "@effect/ui-opentui/testing"
import { FakeNetwork, json, summary } from "@hearsay/core/testing/FakeNetwork"
import { assert, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { KeyValueStore } from "effect/persistence"
import { TestClock } from "effect/testing"
import { RouterStack } from "effect/ui"
import { Locator, TestHost } from "effect/ui/testing"
import { App } from "./App.ts"
import { AppRoute } from "./routes.ts"

// The same world as the web app's tests: every status page says all is
// well and every probe target answers, except GitHub's API, which fails from
// the start: a silent outage.
const network = FakeNetwork.layer((url) =>
  url.pathname.endsWith("/summary.json")
    ? json(summary())
    : url.hostname === "api.github.com"
    ? new Response(null, { status: 503 })
    : new Response(null, { status: 200 })
)

// What `main.ts` provides, faked: the first screen, the network and storage.
// `TestOpenTuiEvents` stands in for the terminal: no native renderer, so no
// FFI, and it records what the app asks of the host, such as quitting.
const appTest = (url: string) =>
  Layer.mergeAll(RouterStack.layer({ routes: AppRoute, url }), network, KeyValueStore.layerMemory, TestOpenTuiEvents.layer)
    .pipe(Layer.provideMerge(TestHost.layer()))

const start = OpenTuiPlay.make(
  App,
  Effect.map(RouterStack.props(AppRoute), ({ stack }) => ({ stack, dataset: "live" as const }))
)

const unreachable = Locator.text("Couldn't reach the status page")

const quits = TestOpenTuiEvents.TestOpenTuiHost.use((host) =>
  Effect.succeed(host.actions.filter((action) => action._tag === "Quit").length)
)

layer(appTest(AppRoute.Dashboard.href()), { buildPerTest: true })("App", (it) => {
  it.effect("shows what every status page says", () =>
    Effect.gen(function*() {
      const play = yield* start
      yield* play.expect(Locator.text("All Systems Operational")).toHaveCount(7)
      yield* play.expect(Locator.text("It's probably you.")).toBeAbsent()
    }))

  it.effect("blames our connection when every page becomes unreachable", () =>
    Effect.gen(function*() {
      const play = yield* start
      yield* (yield* FakeNetwork).setOnline(false)
      yield* TestClock.adjust("60 seconds")
      yield* play.expect(unreachable).toHaveCount(7)
      yield* play.expect(Locator.text("It's probably you.")).toExist()

      // Back online, r reads the selected row's page at once.
      yield* (yield* FakeNetwork).setOnline(true)
      yield* play.pressKey("r")
      yield* play.expect(unreachable).toHaveCount(6)
      yield* play.expect(Locator.text("It's probably you.")).toBeAbsent()
    }))

  it.effect("calls out a vendor whose page is green while our probes fail", () =>
    Effect.gen(function*() {
      const play = yield* start
      // Probes run at once and every 30 seconds: three failures by 60s.
      yield* TestClock.adjust("60 seconds")
      yield* play.expect(Locator.text("Silent outage: GitHub say all is well")).toExist()
      yield* play.expect(Locator.text("silent", { exact: true })).toHaveCount(1)
    }))

  it.effect("opens the selected provider, goes back on Esc, and quits from the dashboard", () =>
    Effect.gen(function*() {
      const play = yield* start
      yield* play.expect(Locator.text("All Systems Operational")).toHaveCount(7)

      // The first row is GitHub, in the first group. Down moves to npm.
      yield* play.pressKey("down")
      yield* play.pressKey("return")
      yield* play.expect(Locator.text("Probe log")).toExist()
      yield* play.expect(Locator.text("registry.npmjs.org")).toHaveCount(0)
      yield* play.expect(Locator.text("status.npmjs.org")).toExist()

      yield* play.pressKey("escape")
      yield* play.expect(Locator.text("Probe log")).toBeAbsent()
      assert.strictEqual(yield* quits, 0)

      yield* play.pressKey("escape")
      assert.strictEqual(yield* quits, 1)
    }))

  it.effect("keeps the dashboard deaf while a provider covers it", () =>
    Effect.gen(function*() {
      const play = yield* start
      yield* play.pressKey("down")
      yield* play.pressKey("return")
      // Heard by the hidden dashboard, these would select GitHub and open it.
      yield* play.pressKey("up")
      yield* play.expectIgnored()
      yield* play.pressKey("return")
      yield* play.expectIgnored()
      yield* play.expect(Locator.text("githubstatus.com")).toBeAbsent()
    }))

  it.effect("quits on q from any screen", () =>
    Effect.gen(function*() {
      const play = yield* start
      yield* play.pressKey("return")
      yield* play.pressKey("q")
      assert.strictEqual(yield* quits, 1)
    }))
})

// `hearsay npm` starts on npm's screen, alone: Esc goes to the dashboard.
layer(appTest(AppRoute.Provider.href({ params: { id: "npm" } })), { buildPerTest: true })("App from a provider", (it) => {
  it.effect("shows the provider's timelines and probe log", () =>
    Effect.gen(function*() {
      const play = yield* start
      yield* TestClock.adjust("30 seconds")
      yield* play.expect(Locator.text("All Systems Operational")).toExist()
      yield* play.expect(Locator.text("Probe log")).toExist()
      yield* play.expect(Locator.text("OK", { exact: true })).toHaveCount(2)
    }))

  it.effect("goes to the dashboard on Esc, then quits", () =>
    Effect.gen(function*() {
      const play = yield* start
      yield* play.pressKey("escape")
      yield* play.expect(Locator.text("Probe log")).toBeAbsent()
      yield* play.expect(Locator.text("All Systems Operational")).toHaveCount(7)
      assert.strictEqual(yield* quits, 0)
      yield* play.pressKey("escape")
      assert.strictEqual(yield* quits, 1)
    }))
})
