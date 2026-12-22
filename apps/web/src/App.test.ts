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
import { groupsOf } from "@hearsay/core/domain/Provider"
import { decodeProviderList, encodeProviderList } from "@hearsay/core/domain/ProviderList"
import { defaultProviders } from "@hearsay/core/providers/services/ProviderStore"

// Every status page says all is well and every probe target answers, except
// GitHub's API, which fails from the start: a silent outage.
const network = FakeNetwork.layer((url) =>
  url.pathname.endsWith("/summary.json")
    ? json(summary())
    : url.hostname === "api.github.com"
    ? new Response(null, { status: 503 })
    : new Response(null, { status: 200 })
)

// Storage holding the default providers, as a visitor who added them has.
const savedProviders = Layer.effectDiscard(Effect.gen(function*() {
  const store = yield* KeyValueStore.KeyValueStore
  yield* store.set("hearsay/providers", yield* Effect.flatMap(defaultProviders, encodeProviderList))
})).pipe(Layer.provideMerge(KeyValueStore.layerMemory))

// What `main.ts` provides, faked: the Router, the network and storage.
// Everything else is the app's own Layers, as in the browser.
const AppTest = Layer.mergeAll(
  Router.memory({ routes: AppRoute, url: AppRoute.Index.href() }),
  network,
  savedProviders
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
      yield* play.expect(Locator.inside(legend, Locator.tag("li"))).toHaveCount(4)
      yield* play.expect(Locator.text("slow > 1s")).toExist()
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
  savedProviders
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

  it.effect("blames our connection when every status page is unreachable, as the dashboard does", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* (yield* FakeNetwork).setOnline(false)
      yield* TestClock.adjust("60 seconds")
      yield* play.expect(Locator.text("Probably your connection: not one status page could be reached.")).toExist()
      yield* play.expect(Locator.text("a browser extension may be blocking the request")).toBeAbsent()
    }))
})

// npm is gone, status page and all, while everyone else answers.
const NpmGoneTest = Layer.mergeAll(
  Router.memory({ routes: AppRoute, url: AppRoute.Provider.href({ params: { id: "npm" } }) }),
  FakeNetwork.layer((url) => url.hostname.endsWith("npmjs.org") ? "refused" : json(summary())),
  savedProviders
).pipe(Layer.provideMerge(TestHost.layer()))

layer(NpmGoneTest, { buildPerTest: true })("ProviderPage of a provider that's gone", (it) => {
  it.effect("doesn't blame our connection while other status pages answer", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* TestClock.adjust("60 seconds")
      yield* play.expect(Locator.text("Couldn't reach the status page")).toExist()
      yield* play.expect(Locator.text("It may be down, or a browser extension may be blocking the request.")).toExist()
      yield* play.expect(Locator.text("Probably your connection")).toBeAbsent()
    }))
})

// One provider left, and its own page open.
const LastProviderTest = Layer.mergeAll(
  Router.memory({ routes: AppRoute, url: AppRoute.Provider.href({ params: { id: "npm" } }) }),
  network,
  Layer.effectDiscard(Effect.gen(function*() {
    const providers = (yield* defaultProviders).filter(({ id }) => id === "npm")
    yield* (yield* KeyValueStore.KeyValueStore).set("hearsay/providers", yield* encodeProviderList(providers))
  })).pipe(Layer.provideMerge(KeyValueStore.layerMemory))
).pipe(Layer.provideMerge(TestHost.layer()))

layer(LastProviderTest, { buildPerTest: true })("Removing the last provider", (it) => {
  it.effect("returns to the first screen with focus on its heading", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.click(HtmlLocator.role("button", { name: "Remove" }))
      yield* play.click(Locator.inside(
        HtmlLocator.role("alertdialog"),
        HtmlLocator.role("button", { name: "Remove" })
      ))
      yield* play.expect(HtmlLocator.role("heading", { name: "Nothing to compare yet" })).toBeFocused()
    }))
})

// A first visit: nothing in storage.
const FirstVisitTest = Layer.mergeAll(
  Router.memory({ routes: AppRoute, url: AppRoute.Index.href() }),
  network,
  KeyValueStore.layerMemory
).pipe(Layer.provideMerge(TestHost.layer()))

layer(FirstVisitTest, { buildPerTest: true })("App on a first visit", (it) => {
  const button = (name: string) => HtmlLocator.role("button", { name })
  const checkbox = (name: string) => HtmlLocator.role("checkbox", { name })
  // The page's own trigger, beside the starters; the footer offers none while
  // the list is empty.
  const addProvider = button("Add provider")

  it.effect("starts with nothing and offers the picked starters", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      const title = HtmlLocator.role("heading", { name: "Nothing to compare yet" })
      yield* play.expect(title).toExist()
      // Arriving takes focus nowhere.
      yield* play.expect(title).toBeFocused(false)
      yield* play.expect(addProvider).toHaveCount(1)
      yield* play.expect(button("Import a list")).toExist()
      yield* play.expect(button("Export")).toBeAbsent()

      yield* play.expect(checkbox("GitHub")).toHaveAttribute("aria-checked", "true")
      yield* play.expect(checkbox("Claude")).toHaveAttribute("aria-checked", "true")
      yield* play.click(checkbox("Cloudflare"))
      yield* play.click(button("Add 2 providers"))
      yield* play.expect(HtmlLocator.role("link", { name: "GitHub" })).toExist()
      yield* play.expect(HtmlLocator.role("link", { name: "Claude" })).toExist()
      yield* play.expect(HtmlLocator.role("link", { name: "Cloudflare" })).toBeAbsent()
      yield* play.expect(HtmlLocator.role("dialog")).toBeAbsent()
      // The button that opened it left with the first-run page, so focus
      // goes to the verdict.
      yield* play.expect(HtmlLocator.role("heading", { level: 1 })).toBeFocused()
      // With something on the list, adding goes straight to the form. The
      // top bar and the footer both offer it again.
      yield* play.expect(addProvider).toHaveCount(2)
    }))

  it.effect("adds the starters under no group, so the board has no folders", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.click(button("Add 3 providers"))
      yield* play.expect(HtmlLocator.role("link", { name: "Claude" })).toExist()
      yield* play.expect(HtmlLocator.role("group", { name: "Folders" })).toBeAbsent()
      const saved = yield* (yield* KeyValueStore.KeyValueStore).get("hearsay/providers")
      const providers = yield* decodeProviderList(saved ?? "")
      assert.deepStrictEqual(providers.map((provider) => "group" in provider), [false, false, false])
    }))

  it.effect("files the starters under a group named on the way", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.type(HtmlLocator.role("textbox", { name: "Group" }), " side projects ")
      yield* play.click(button("Add 3 providers"))
      yield* play.expect(HtmlLocator.role("button", { name: /^side projects, 3 providers/ })).toExist()
      const saved = yield* (yield* KeyValueStore.KeyValueStore).get("hearsay/providers")
      assert.deepStrictEqual(groupsOf(yield* decodeProviderList(saved ?? "")), ["side projects"])
    }))

  it.effect("goes on to the form for a provider of one's own", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      for (const name of ["GitHub", "Claude", "Cloudflare"]) yield* play.click(checkbox(name))
      yield* play.expect(button("Pick at least one")).toBeDisabled()
      yield* play.click(addProvider)
      yield* play.expect(HtmlLocator.role("dialog", { name: "Add a provider" })).toExist()
      // The kit moves focus here in a browser; the test host doesn't run that.
      yield* play.expect(HtmlLocator.role("textbox", { name: "Name" })).toHaveAttribute("autofocus", "")
      const store = yield* KeyValueStore.KeyValueStore
      assert.isUndefined(yield* store.get("hearsay/providers"))
    }))

  it.effect("starts over with an empty list when the saved one can't be read", () =>
    Effect.gen(function*() {
      const store = yield* KeyValueStore.KeyValueStore
      yield* store.set("hearsay/providers", "{corrupt")
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.click(button("Start over with an empty list"))
      yield* play.expect(HtmlLocator.role("heading", { name: "Nothing to compare yet" })).toBeFocused()
      assert.strictEqual(yield* store.get("hearsay/providers-unreadable"), "{corrupt")
    }))

  it.effect("keeps a list that was emptied on purpose empty", () =>
    Effect.gen(function*() {
      const store = yield* KeyValueStore.KeyValueStore
      const saved = yield* encodeProviderList([])
      yield* store.set("hearsay/providers", saved)
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.expect(HtmlLocator.role("heading", { name: "Nothing to compare yet" })).toExist()
      assert.strictEqual(yield* store.get("hearsay/providers"), saved)
    }))
})

// Storage with room for one provider, not for three.
const SmallStorageTest = Layer.mergeAll(
  Router.memory({ routes: AppRoute, url: AppRoute.Index.href() }),
  network,
  Layer.effect(
    KeyValueStore.KeyValueStore,
    Effect.map(KeyValueStore.KeyValueStore, (store) =>
      KeyValueStore.make({
        ...store,
        set: (key, value) =>
          value.length > 400
            ? Effect.fail(new KeyValueStore.KeyValueStoreError({ method: "set", key, message: "Storage is full" }))
            : store.set(key, value)
      }))
  ).pipe(Layer.provide(KeyValueStore.layerMemory))
).pipe(Layer.provideMerge(TestHost.layer()))

layer(SmallStorageTest, { buildPerTest: true })("App on a first visit with little storage", (it) => {
  it.effect("adds all the starters or none, and says why on the first screen", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* play.click(HtmlLocator.role("button", { name: "Add 3 providers" }))
      yield* play.expect(alerts).toHaveText("Couldn't save the providers. Storage is full")
      yield* play.expect(HtmlLocator.role("heading", { name: "Nothing to compare yet" })).toExist()
      assert.isUndefined(yield* (yield* KeyValueStore.KeyValueStore).get("hearsay/providers"))
      // Fewer picks fit.
      yield* play.click(HtmlLocator.role("checkbox", { name: "Claude" }))
      yield* play.click(HtmlLocator.role("checkbox", { name: "Cloudflare" }))
      yield* play.click(HtmlLocator.role("button", { name: "Add 1 provider" }))
      yield* play.expect(HtmlLocator.role("link", { name: "GitHub" })).toExist()
    }))
})

// Every page says all is well, and no probe target lets a browser read its
// status: they may all be failing.
const HiddenTest = Layer.mergeAll(
  Router.memory({ routes: AppRoute, url: AppRoute.Index.href() }),
  FakeNetwork.layer((url) => url.pathname.endsWith("/summary.json") ? json(summary()) : "unreadable"),
  savedProviders
).pipe(Layer.provideMerge(TestHost.layer()))

layer(HiddenTest, { buildPerTest: true })("App with hidden statuses", (it) => {
  it.effect("shows them as reachable, neither fine nor failed", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
      yield* TestClock.adjust("60 seconds")
      yield* play.expect(Locator.text("7 services hide their status from our probes")).toExist()
      yield* play.expect(Locator.text("≤100%")).toHaveCount(7)
      yield* play.expect(HtmlLocator.role("heading", { name: /^Exhibit A/ })).toBeAbsent()
      yield* play.expect(
        HtmlLocator.role("img", { name: "Last 3 probes: 0 failed, 0 slow, 3 reachable with a hidden status" })
      ).toHaveCount(7)
    }))
})

// Probe targets that answer in every way there is, and an empty list.
const ProbeCheckTest = Layer.mergeAll(
  Router.memory({ routes: AppRoute, url: AppRoute.Index.href() }),
  FakeNetwork.layer((url) => {
    if (url.pathname.endsWith("/summary.json")) return json(summary())
    if (url.hostname === "readable.example.com") return new Response(null, { status: 401 })
    if (url.hostname === "failing.example.com") return new Response(null, { status: 503 })
    if (url.hostname === "hidden.example.com") return "unreadable"
    if (url.hostname === "refused.example.com") return "refused"
    return url.hostname === "silent.example.com" ? undefined : new Response(null, { status: 200 })
  }),
  KeyValueStore.layerMemory
).pipe(Layer.provideMerge(TestHost.layer()))

layer(ProbeCheckTest, { buildPerTest: true })("App checking a probe address", (it) => {
  const field = (name: string) => HtmlLocator.role("textbox", { name })
  const save = HtmlLocator.role("button", { name: "Save & start polling" })
  const openForm = Effect.gen(function*() {
    const play = yield* HtmlPlay.make(App, Router.props(AppRoute))
    yield* play.click(HtmlLocator.role("button", { name: "Add provider" }))
    yield* play.type(field("Name"), "Example")
    yield* play.type(field("Status page"), "https://status.example.com")
    return play
  })
  const trying = Locator.text("Trying the address…")

  it.effect("tries it once typing pauses, and says how it answers", () =>
    Effect.gen(function*() {
      const play = yield* openForm
      for (
        const [host, message] of [
          ["readable", "Readable. Answers 401, which counts as up."],
          ["failing", "Readable. Answers 503, which counts as down."],
          ["hidden", "Answers, but a browser can't read its status. It will show as reachable."],
          ["refused", "Couldn't reach it from this browser. It may be down, block other sites, or be blocked by a browser extension."]
        ] as const
      ) {
        const url = `https://${host}.example.com/`
        const asked = Effect.map((yield* FakeNetwork).requested, (urls) => urls.includes(url))
        yield* play.type(field("Probe URL"), url)
        yield* play.expect(trying).toExist()
        assert.isFalse(yield* asked)
        yield* TestClock.adjust("600 millis")
        assert.isTrue(yield* asked)
        yield* play.expect(Locator.text(message)).toExist()
        yield* play.expect(trying).toBeAbsent()
      }
    }))

  it.effect("saves an address it couldn't reach", () =>
    Effect.gen(function*() {
      const play = yield* openForm
      yield* play.type(field("Probe URL"), "https://refused.example.com")
      yield* TestClock.adjust("600 millis")
      yield* play.expect(Locator.text("Couldn't reach it from this browser.")).toExist()
      yield* play.click(save)
      yield* play.expect(HtmlLocator.role("dialog")).toBeAbsent()
      yield* play.expect(HtmlLocator.role("link", { name: "Example" })).toExist()
    }))

  it.effect("saves while the address is still being tried", () =>
    Effect.gen(function*() {
      const play = yield* openForm
      yield* play.type(field("Probe URL"), "https://silent.example.com")
      yield* TestClock.adjust("2 seconds")
      yield* play.expect(trying).toExist()
      yield* play.click(save)
      yield* play.expect(HtmlLocator.role("dialog")).toBeAbsent()
      yield* play.expect(HtmlLocator.role("link", { name: "Example" })).toExist()
    }))
})
