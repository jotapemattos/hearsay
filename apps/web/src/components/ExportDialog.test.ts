import { type Provider, ProviderStoreError } from "@hearsay/core/domain/Provider"
import { decodeProviderList, providerListFormat } from "@hearsay/core/domain/ProviderList"
import { ProviderStore } from "@hearsay/core/providers/services/ProviderStore"
import { assert, describe, it, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { KeyValueStore } from "effect/persistence"
import { HtmlFiles } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, TestFiles } from "effect/ui/html/testing"
import { Locator, Story, TestHost } from "effect/ui/testing"
import { ExportDialog, ExportDialogMessage, ExportProviders } from "./ExportDialog.ts"

const provider = (id: string, name: string, group: string): Provider => ({
  id,
  name,
  group,
  kind: "statuspage",
  statusUrl: `https://status.${id}.example`
})
const github = { ...provider("github", "GitHub", "work"), probeUrl: "https://api.github.com/rate_limit" }
const vercel = provider("vercel", "Vercel", "work")
const fly = provider("fly-io", "Fly.io", "side projects")
const sakura = provider("sakura", "さくらインターネット 稼働状況", "🚀 side projects")
const providers = [github, fly, vercel, sakura]

describe("ExportDialog", () => {
  it.effect("opens with every provider picked, and exports them all", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ExportDialog, { providers })
      s.send(ExportDialogMessage.RequestedOpenExportDialog())
      assert.isTrue(s.model.open)
      assert.deepStrictEqual(s.model.selected, ["github", "fly-io", "vercel", "sakura"])
      s.send(ExportDialogMessage.ClickedExport())
        .expectExact(ExportProviders.make({ ids: ["github", "fly-io", "vercel", "sakura"] }))
        .resolve(ExportProviders, ExportDialogMessage.ExportedProviders())
      assert.isFalse(s.model.open)
    }))

  it.effect("drops and picks whole folders and single providers, exporting in the list's order", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ExportDialog, { providers })
      s.send(ExportDialogMessage.RequestedOpenExportDialog())
        .send(ExportDialogMessage.ToggledFolder({ group: "work", picked: false }))
      assert.deepStrictEqual(s.model.selected, ["fly-io", "sakura"])
      s.send(ExportDialogMessage.ToggledProvider({ id: "sakura", picked: false }))
        .send(ExportDialogMessage.ToggledProvider({ id: "vercel", picked: true }))
      assert.deepStrictEqual(s.model.selected, ["fly-io", "vercel"])
      s.send(ExportDialogMessage.ToggledFolder({ group: "work", picked: true }))
        .send(ExportDialogMessage.ClickedExport())
        .expectExact(ExportProviders.make({ ids: ["github", "fly-io", "vercel"] }))
        .resolve(ExportProviders, ExportDialogMessage.ExportedProviders())
    }))

  it.effect("picks none and all at once, and exports nothing while none is picked", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ExportDialog, { providers })
      s.send(ExportDialogMessage.RequestedOpenExportDialog())
        .send(ExportDialogMessage.ToggledAllProviders({ picked: false }))
      assert.deepStrictEqual(s.model.selected, [])
      s.send(ExportDialogMessage.ClickedExport()).expectNone()
      s.send(ExportDialogMessage.ToggledAllProviders({ picked: true }))
      assert.deepStrictEqual(s.model.selected, ["github", "fly-io", "vercel", "sakura"])
    }))

  it.effect("starts from everything again on every opening", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ExportDialog, { providers })
      s.send(ExportDialogMessage.RequestedOpenExportDialog())
        .send(ExportDialogMessage.ToggledAllProviders({ picked: false }))
        .send(ExportDialogMessage.RequestedCloseExportDialog())
        .send(ExportDialogMessage.RequestedOpenExportDialog())
      assert.deepStrictEqual(s.model.selected, ["github", "fly-io", "vercel", "sakura"])
    }))

  it.effect("stays open with the reason when the export fails", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ExportDialog, { providers })
      s.send(ExportDialogMessage.RequestedOpenExportDialog())
        .send(ExportDialogMessage.ClickedExport())
        .resolve(ExportProviders, ExportDialogMessage.FailedExport({ message: "Couldn't read the saved providers." }))
      assert.isTrue(s.model.open)
      assert.strictEqual(s.model.problem, "Couldn't read the saved providers.")
    }))
})

// The download over the store the browser uses, with `localStorage` in
// memory and `TestFiles` recording downloads.
const ExportTest = ExportProviders.layer.pipe(
  Layer.provideMerge(ProviderStore.layerKeyValueStore),
  Layer.provideMerge(Layer.merge(KeyValueStore.layerMemory, TestFiles.layer))
)

const downloaded = Effect.gen(function*() {
  const [file, ...rest] = yield* TestFiles.downloads
  assert.strictEqual(rest.length, 0)
  assert.strictEqual(file?.name, "hearsay-providers-1970-01-01.json")
  return yield* HtmlFiles.readAsText(file!)
})

// What a user and a screen reader get, on TestHost with the real Command
// over an in-memory store: named checkboxes, mixed for a partly picked
// folder, a live count, and a file holding only what was picked.
const PlayTest = ExportProviders.layer.pipe(
  Layer.provideMerge(ProviderStore.layerMemory(providers)),
  Layer.provideMerge(Layer.merge(TestHost.layer(), TestFiles.layer))
)

layer(PlayTest, { buildPerTest: true })("ExportDialog in a Play", (it) => {
  const checkbox = (name: string) => HtmlLocator.role("checkbox", { name })
  const exportButton = (name: string | RegExp) => HtmlLocator.role("button", { name })
  const confirm = Locator.and(HtmlLocator.role("button"), Locator.attr("class", /export__confirm/))

  it.effect("shows partly picked folders as mixed, counts, and exports only what's picked", () =>
    Effect.gen(function*() {
      const play = yield* HtmlPlay.make(ExportDialog, { providers })
      yield* play.click(exportButton("Export"))
      yield* play.expect(HtmlLocator.role("dialog", { name: "Export providers" })).toExist()
      yield* play.expect(checkbox("All providers")).toHaveAttribute("aria-checked", "true")
      yield* play.expect(confirm).toHaveText("Export 4 providers")
      yield* play.expect(confirm).toBeDisabled(false)

      yield* play.click(checkbox("Vercel"))
      yield* play.expect(checkbox("Vercel")).toHaveAttribute("aria-checked", "false")
      yield* play.expect(checkbox("work")).toHaveAttribute("aria-checked", "mixed")
      yield* play.expect(checkbox("All providers")).toHaveAttribute("aria-checked", "mixed")
      yield* play.expect(HtmlLocator.role("status")).toHaveText("3 of 4 providers")

      // A mixed folder ticks to all; the master clears everything.
      yield* play.click(checkbox("work"))
      yield* play.expect(checkbox("work")).toHaveAttribute("aria-checked", "true")
      yield* play.click(checkbox("All providers"))
      yield* play.expect(checkbox("さくらインターネット 稼働状況")).toHaveAttribute("aria-checked", "false")
      yield* play.expect(HtmlLocator.role("status")).toHaveText("0 of 4 providers")
      yield* play.expect(confirm).toBeDisabled()

      yield* play.click(checkbox("🚀 side projects"))
      yield* play.click(checkbox("GitHub"))
      yield* play.click(exportButton("Export 2 providers"))
      assert.deepStrictEqual(JSON.parse(yield* downloaded).providers, [github, sakura])
    }))
})

layer(ExportTest, { buildPerTest: true })("ExportProviders", (it) => {
  it.effect("downloads only the picked providers, in the saved order, as a versioned list", () =>
    Effect.gen(function*() {
      yield* (yield* ProviderStore).replaceAll(providers)
      assert.deepStrictEqual(
        yield* ExportProviders.make({ ids: ["sakura", "github"] }).effect,
        ExportDialogMessage.ExportedProviders()
      )
      const text = yield* downloaded
      assert.deepStrictEqual(JSON.parse(text), { format: providerListFormat, version: 1, providers: [github, sakura] })
      // The same codec import uses reads it back.
      assert.deepStrictEqual(yield* decodeProviderList(text), [github, sakura])
    }))

  it.effect("leaves out ids that are no longer saved", () =>
    Effect.gen(function*() {
      yield* (yield* ProviderStore).replaceAll([fly])
      yield* ExportProviders.make({ ids: ["github", "fly-io"] }).effect
      assert.deepStrictEqual(JSON.parse(yield* downloaded).providers, [fly])
    }))

  it.effect("downloads nothing when none of the picked are saved any more", () =>
    Effect.gen(function*() {
      yield* (yield* ProviderStore).replaceAll([fly])
      assert.deepStrictEqual(
        yield* ExportProviders.make({ ids: ["github"] }).effect,
        ExportDialogMessage.FailedExport({ message: "None of the picked providers are saved any more." })
      )
      assert.deepStrictEqual(yield* TestFiles.downloads, [])
    }))
})

const BrokenStore = Layer.succeed(
  ProviderStore,
  ProviderStore.of({
    list: Effect.fail(new ProviderStoreError({ message: "Couldn't read the saved providers." })),
    replaceAll: () => Effect.void,
    save: () => Effect.void,
    remove: () => Effect.void
  })
)

layer(ExportProviders.layer.pipe(Layer.provideMerge(Layer.merge(BrokenStore, TestFiles.layer))))(
  "ExportProviders on an unreadable store",
  (it) => {
    it.effect("answers with the reason instead of failing", () =>
      Effect.gen(function*() {
        assert.deepStrictEqual(
          yield* ExportProviders.make({ ids: ["github"] }).effect,
          ExportDialogMessage.FailedExport({ message: "Couldn't read the saved providers." })
        )
        assert.deepStrictEqual(yield* TestFiles.downloads, [])
      }))
  }
)
