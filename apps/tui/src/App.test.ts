import { OpenTuiPlay, TestOpenTuiEvents } from "@effect/ui-opentui/testing"
import { platformRequestUrl } from "@hearsay/core/providers/ProviderForm"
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
// the start: a silent outage. OpenBot's page is HTML at every path, on no
// platform hearsay reads.
const network = FakeNetwork.layer((url) =>
  url.hostname === "status.openbot.run"
    ? new Response("<html></html>", { status: 404 })
    : url.pathname.endsWith("/summary.json")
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

layer(appTest(AppRoute.Dashboard.href()), { buildPerTest: true })("App managing providers", (it) => {
  const allWell = Locator.text("All Systems Operational")
  // The form's title is drawn in its border: its footer is text.
  const form = Locator.text("next field")

  it.effect("adds a provider from the form, in the first group", () =>
    Effect.gen(function*() {
      const play = yield* start
      yield* play.expect(allWell).toHaveCount(7)
      yield* play.pressKey("n")
      yield* play.expect(form).toExist()
      yield* play.type("Fly.io")
      // The group starts as the first one in use; the status page is next.
      yield* play.pressKey("tab")
      yield* play.pressKey("tab")
      yield* play.type("https://status.flyio.net")
      yield* play.pressKey("return")
      yield* play.expect(form).toBeAbsent()
      yield* play.expect(Locator.text("Fly.io")).toExist()
      yield* play.expect(Locator.text("WORK  5 providers")).toExist()
      yield* play.expect(allWell).toHaveCount(8)
    }))

  it.effect("tries the probe address once typing pauses, and saves whatever it finds", () =>
    Effect.gen(function*() {
      const play = yield* start
      yield* play.pressKey("n")
      yield* play.type("Fly.io")
      yield* play.pressKey("tab")
      yield* play.pressKey("tab")
      yield* play.type("https://status.flyio.net")
      yield* play.pressKey("tab")
      yield* play.type("https://api.fly.io")
      yield* play.expect(Locator.text("Trying the address…")).toExist()
      yield* TestClock.adjust("600 millis")
      yield* play.expect(Locator.text("Readable. Answers 200, which counts as up.")).toExist()

      yield* (yield* FakeNetwork).setOnline(false)
      yield* play.type("/v1")
      yield* TestClock.adjust("600 millis")
      yield* play.expect(Locator.text("Couldn't reach it from this terminal. It may be down.")).toExist()

      yield* (yield* FakeNetwork).setOnline(true)
      yield* play.pressKey("return")
      yield* play.expect(form).toBeAbsent()
      yield* play.expect(Locator.text("Fly.io")).toExist()
    }))

  it.effect("shows every error on Enter, and saves nothing", () =>
    Effect.gen(function*() {
      const play = yield* start
      yield* play.pressKey("n")
      yield* play.pressKey("return")
      yield* play.expect(Locator.text("Give it a name")).toExist()
      yield* play.expect(Locator.text("Add its status page address")).toExist()
      yield* play.pressKey("escape")
      yield* play.expect(allWell).toHaveCount(7)
      assert.strictEqual(yield* quits, 0)
    }))

  it.effect("refuses a page on no platform it reads, on its field", () =>
    Effect.gen(function*() {
      const play = yield* start
      yield* play.pressKey("n")
      yield* play.type("OpenBot")
      yield* play.pressKey("tab")
      yield* play.pressKey("tab")
      yield* play.type("https://status.openbot.run")
      yield* play.pressKey("return")
      yield* play.expect(Locator.text("hearsay can't read this page")).toExist()
      yield* play.expect(form).toExist()

      // It offers to request the platform, and copies the link on ^O.
      yield* play.expect(Locator.text("Request this platform")).toExist()
      yield* play.pressKey("o", { ctrl: true })
      yield* play.expect(Locator.text("Copied the request link.")).toExist()
      const copied = yield* TestOpenTuiEvents.TestOpenTuiHost.use((host) => Effect.succeed(host.clipboard.get("clipboard")))
      assert.strictEqual(copied, platformRequestUrl("https://status.openbot.run"))

      // Changing the address drops the link, which was about the old one.
      yield* play.type("/")
      yield* play.expect(Locator.text("Request this platform")).toBeAbsent()
      yield* play.expect(Locator.text("copy request link")).toBeAbsent()
    }))

  it.effect("edits the selected provider, keeping its place", () =>
    Effect.gen(function*() {
      const play = yield* start
      yield* play.expect(allWell).toHaveCount(7)
      yield* play.pressKey("e")
      yield* play.expect(form).toExist()
      yield* play.type(" Enterprise")
      yield* play.pressKey("return")
      yield* play.expect(form).toBeAbsent()
      yield* play.expect(Locator.text("GitHub Enterprise")).toExist()
      yield* play.expect(allWell).toHaveCount(7)
    }))

  it.effect("asks before removing, and keeps it on n", () =>
    Effect.gen(function*() {
      const play = yield* start
      yield* play.expect(allWell).toHaveCount(7)
      yield* play.pressKey("d")
      yield* play.expect(Locator.text("Remove GitHub?")).toExist()
      // Other keys aren't heard while it asks.
      yield* play.pressKey("down")
      yield* play.expectIgnored()
      yield* play.pressKey("n")
      yield* play.expect(Locator.text("Remove GitHub?")).toBeAbsent()
      yield* play.expect(allWell).toHaveCount(7)

      yield* play.pressKey("d")
      yield* play.pressKey("y")
      yield* play.expect(Locator.text("githubstatus.com")).toBeAbsent()
      yield* play.expect(allWell).toHaveCount(6)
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

layer(appTest(AppRoute.Dashboard.href()), { buildPerTest: true })("App with a provider under no group", (it) => {
  it.effect("draws it with no group label, and opens it", () =>
    Effect.gen(function*() {
      const fly = { id: "fly-io", name: "Fly.io", kind: "statuspage", statusUrl: "https://status.flyio.net" }
      yield* (yield* KeyValueStore.KeyValueStore).set("hearsay/providers", JSON.stringify([fly]))
      const play = yield* start
      yield* play.expect(Locator.text("All Systems Operational")).toHaveCount(1)
      yield* play.expect(Locator.text("UNDEFINED")).toBeAbsent()
      yield* play.pressKey("return")
      yield* play.expect(Locator.text("status.flyio.net")).toExist()
      yield* play.expect(Locator.text("undefined")).toBeAbsent()
    }))
})
