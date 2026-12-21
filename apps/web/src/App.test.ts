import { assert, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { KeyValueStore } from "effect/persistence"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { App } from "./App.ts"
import { AppRoute } from "./routes.ts"
import { FakeNetwork, json, summary } from "@hearsay/core/testing/FakeNetwork"

// Every status page says all is well and every probe target answers, except
// GitHub's API, which fails from the start: a silent outage.
const network = FakeNetwork.layer((url) =>
  url.pathname.endsWith("/summary.json")
    ? json(summary())
    : url.hostname === "api.github.com"
    ? new Response(null, { status: 503 })
    : new Response(null, { status: 200 })
)

// What `main.ts` provides, faked: the Router, the network and storage.
// Everything else is the app's own Layers, as in the browser.
const AppTest = Layer.mergeAll(
  Router.memory({ routes: AppRoute, url: AppRoute.Index.href() }),
  network,
  KeyValueStore.layerMemory
).pipe(Layer.provideMerge(TestHost.layer()))

const alerts = HtmlLocator.role("alert")
const unreachable = Locator.text("Couldn't reach the status page")

layer(AppTest, { buildPerTest: true })("App", (it) => {
  it.effect("shows what every status page says", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(Locator.text("All Systems Operational")).toHaveCount(7)
      yield* play.expect(alerts).toBeAbsent()
    }))

  // Milestone 3's definition of done: turning off the network gives every
  // row the right tagged error, and the hero says it's probably us.
  it.effect("blames our connection when every page becomes unreachable", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* (yield* FakeNetwork).setOnline(false)
      yield* TestClock.adjust("60 seconds")
      yield* play.expect(unreachable).toHaveCount(7)
      yield* play.expect(Locator.text("Probably you.")).toExist()
      yield* play.expect(HtmlLocator.role("button", { name: /^Retry / })).toHaveCount(7)

      // Back online, Retry reads GitHub's page at once, without waiting for
      // the next poll.
      yield* (yield* FakeNetwork).setOnline(true)
      yield* play.click(HtmlLocator.role("button", { name: "Retry GitHub" }))
      yield* play.expect(unreachable).toHaveCount(6)
      yield* play.expect(Locator.text("Probably you.")).toBeAbsent()
    }))

  it.effect("calls out a vendor whose page is green while our probes fail", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      // Probes run at once and every 30 seconds: three failures by 60s.
      yield* TestClock.adjust("60 seconds")
      // GitHub is put on the stand as Exhibit A, and the hero names it.
      yield* play.expect(HtmlLocator.role("heading", { name: "Exhibit A: GitHub" })).toExist()
      yield* play.expect(HtmlLocator.role("link", { name: "Open GitHub's case" }))
        .toHaveAttribute("href", "/providers/github")
      yield* play.expect(Locator.text("GitHub is keeping quiet about one")).toExist()
    }))

  it.effect("files the board's providers in folders by group", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const work = HtmlLocator.role("button", { name: /^work, / })
      const side = HtmlLocator.role("button", { name: /^side projects, 3 providers/ })
      // Every folder starts unpicked, and says what's inside.
      yield* play.expect(work).toHaveAttribute("aria-pressed", "false")
      yield* play.expect(side).toExist()
      yield* play.expect(HtmlLocator.role("link", { name: "npm" })).toExist()
      // Picking a folder narrows the board to it; picking it again undoes it.
      yield* play.click(side)
      yield* play.expect(side).toHaveAttribute("aria-pressed", "true")
      yield* play.expect(HtmlLocator.role("link", { name: "npm" })).toBeAbsent()
      yield* play.click(side)
      yield* play.expect(side).toHaveAttribute("aria-pressed", "false")
      yield* play.expect(HtmlLocator.role("link", { name: "npm" })).toExist()
    }))

  it.effect("narrows the board to providers with a problem", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(HtmlLocator.role("link", { name: "npm" })).toExist()
      yield* play.click(HtmlLocator.role("button", { name: "Issues only" }))
      yield* play.expect(HtmlLocator.role("link", { name: "npm" })).toBeAbsent()
      yield* play.expect(Locator.text("Nobody else has a problem right now.")).toExist()
    }))

  it.effect("keys the colours of the board's probe bars", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const legend = HtmlLocator.role("list", { name: "Legend" })
      yield* play.expect(Locator.inside(legend, Locator.tag("li"))).toHaveCount(3)
      yield* play.expect(Locator.text("slow > 1s")).toExist()
    }))

  it.effect("offers adding and importing when the list is empty", () =>
    Effect.gen(function*() {
      const store = yield* KeyValueStore.KeyValueStore
      yield* store.set("hearsay/providers", JSON.stringify({ format: "hearsay/providers", version: 1, providers: [] }))
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(HtmlLocator.role("heading", { name: "Nothing to compare yet" })).toExist()
      yield* play.expect(HtmlLocator.role("button", { name: "Import a list" })).toExist()
      // The top bar's copies are gone; the footer keeps its own.
      yield* play.expect(HtmlLocator.role("button", { name: "Add provider" })).toHaveCount(2)
      yield* play.click(HtmlLocator.role("button", { name: "Or start with GitHub, npm, Vercel and others" }))
      yield* play.expect(HtmlLocator.role("link", { name: "npm" })).toExist()
    }))

  it.effect("links each row to its provider's page", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(HtmlLocator.role("link", { name: "npm" })).toHaveAttribute("href", "/providers/npm")
    }))
})

// Plain anchors navigate because the browser Router intercepts their clicks;
// the memory Router doesn't, so this one starts on the provider's page.
const ProviderPageTest = Layer.mergeAll(
  Router.memory({ routes: AppRoute, url: AppRoute.Provider.href({ params: { id: "npm" } }) }),
  network,
  KeyValueStore.layerMemory
).pipe(Layer.provideMerge(TestHost.layer()))

layer(ProviderPageTest, { buildPerTest: true })("ProviderPage", (it) => {
  it.effect("shows both timelines and the probe log", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* TestClock.adjust("30 seconds")
      yield* play.expect(HtmlLocator.role("heading", { name: "npm", level: 2 })).toExist()
      yield* play.expect(HtmlLocator.role("list", { name: "Probes, oldest first" })).toExist()
      // Two probes so far, newest first.
      yield* play.expect(Locator.inside(Locator.tag("tbody"), Locator.tag("tr"))).toHaveCount(2)
      assert.strictEqual(play.root.head().title, "npm · hearsay")
    }))

  it("shows the newest probes first and the rest on request", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      // A probe at once and every 30 seconds: eleven by 300s.
      yield* TestClock.adjust("300 seconds")
      const rows = Locator.inside(Locator.tag("tbody"), Locator.tag("tr"))
      yield* play.expect(rows).toHaveCount(8)
      yield* play.click(HtmlLocator.role("button", { name: "Show all 11" }))
      yield* play.expect(rows).toHaveCount(11)
    }))
})
