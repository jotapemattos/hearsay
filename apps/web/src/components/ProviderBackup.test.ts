import { type Provider, ProviderStoreError } from "@hearsay/core/domain/Provider"
import { providerListFormat } from "@hearsay/core/domain/ProviderList"
import { ProviderStore } from "@hearsay/core/providers/services/ProviderStore"
import { assert, describe, it, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { KeyValueStore } from "effect/persistence"
import { HtmlCommand, HtmlFiles } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, TestFiles } from "effect/ui/html/testing"
import { Story, TestHost } from "effect/ui/testing"
import { ExportDialogMessage, ExportProviders } from "./ExportDialog.ts"
import {
  BackupDialog,
  ImportProviders,
  ProviderBackup,
  ProviderBackupMessage,
  ReadProviderFile
} from "./ProviderBackup.ts"

const github: Provider = {
  id: "github",
  name: "GitHub",
  group: "work",
  kind: "statuspage",
  statusUrl: "https://www.githubstatus.com",
  probeUrl: "https://api.github.com/rate_limit"
}
const fly: Provider = { id: "fly-io", name: "Fly.io", group: "side projects", kind: "statuspage", statusUrl: "https://status.flyio.net" }
const vercel: Provider = { id: "vercel", name: "Vercel", group: "work", kind: "statuspage", statusUrl: "https://www.vercel-status.com" }

const jsonFile = (body: string, name = "backup.json") => new File([body], name, { type: "application/json" })
const exported = (providers: ReadonlyArray<Provider>) =>
  jsonFile(JSON.stringify({ format: providerListFormat, version: 1, providers }))

describe("ProviderBackup", () => {
  it.effect("picks a file, reads it, asks before replacing, and closes once replaced", () =>
    Effect.gen(function*() {
      const file = exported([fly])
      const s = yield* Story.make(ProviderBackup, { providers: [github, fly] })
      s.send(ProviderBackupMessage.ClickedImport())
        .resolve(HtmlFiles.Pick, { opened: true, files: [file] })
        .expectExact(ReadProviderFile.make({ file }))
      assert.deepStrictEqual(s.model.dialog, BackupDialog.Reading({ name: "backup.json" }))
      s.resolve(ReadProviderFile, ProviderBackupMessage.ReadProviderFile({ name: "backup.json", providers: [fly] }))
      assert.deepStrictEqual(s.model.dialog, BackupDialog.Confirming({ name: "backup.json", providers: [fly] }))
      // A list with something on it gets both ways to import, defaulting to
      // Add for a smaller file.
      assert.isTrue(s.model.choices)
      assert.strictEqual(s.model.mode, "add")
      s.send(ProviderBackupMessage.ClickedConfirmImport())
        .expectExact(ImportProviders.make({ providers: [fly], mode: "add" }))
        .resolve(ImportProviders, ProviderBackupMessage.SucceededImportProviders())
        // Focus goes back to the Import button, which the picker's own
        // file input had taken it from.
        .resolve(HtmlCommand.Focus, { found: true })
      assert.deepStrictEqual(s.model.dialog, BackupDialog.Closed())
    }))

  it.effect("changes nothing when the picker closes without a file", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ProviderBackup, { providers: [github, fly] })
      s.send(ProviderBackupMessage.ClickedImport())
        .resolve(HtmlFiles.Pick, { opened: true, files: [] })
        .expectNone()
      assert.deepStrictEqual(s.model.dialog, BackupDialog.Closed())
    }))

  it.effect("says why a file was refused, and replaces nothing", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ProviderBackup, { providers: [github, fly] })
      s.send(ProviderBackupMessage.ChoseFiles({ files: [jsonFile("nope", "notes.txt")] }))
        .resolve(ReadProviderFile, ProviderBackupMessage.RejectedProviderFile({ name: "notes.txt", message: "It isn't JSON." }))
        .expectNone()
      assert.deepStrictEqual(
        s.model.dialog,
        BackupDialog.Problem({ title: "Couldn't import notes.txt", message: "It isn't JSON." })
      )
      s.send(ProviderBackupMessage.RequestedCloseBackupDialog())
        .resolve(HtmlCommand.Focus, { found: true })
      assert.deepStrictEqual(s.model.dialog, BackupDialog.Closed())
    }))

  it.effect("keeps the dialog open with the reason when replacing fails", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ProviderBackup, { providers: [] })
      s.send(ProviderBackupMessage.ReadProviderFile({ name: "backup.json", providers: [fly] }))
      // Nothing to add to or replace: the file becomes the list, so the
      // dialog asks nothing.
      assert.isFalse(s.model.choices)
      assert.strictEqual(s.model.mode, "replace")
      s.send(ProviderBackupMessage.PickedImportMode({ mode: "replace" }))
        .send(ProviderBackupMessage.ClickedConfirmImport())
        .expectExact(ImportProviders.make({ providers: [fly], mode: "replace" }))
        .resolve(ImportProviders, ProviderBackupMessage.FailedImportProviders({ message: "Storage is full" }))
      assert.strictEqual(s.model.dialog._tag, "Confirming")
      assert.strictEqual(s.model.problem, "Storage is full")
    }))
})

// The dialog a user meets, on TestHost with the real Commands over an
// in-memory store: a file smaller than the list starts on Add, the arrow
// keys move between the two choices, and the one picked is what's written.
const BackupPlayTest = Layer.mergeAll(ImportProviders.layer, ExportProviders.layer).pipe(
  Layer.provideMerge(ProviderStore.layerKeyValueStore),
  Layer.provideMerge(Layer.merge(TestHost.layer(), TestFiles.layer)),
  Layer.provideMerge(KeyValueStore.layerMemory)
)

layer(BackupPlayTest, { buildPerTest: true })("ProviderBackup in a Play", (it) => {
  const radio = (name: RegExp) => HtmlLocator.role("radio", { name })

  it.effect("offers Add and Replace, starting on Add for a file smaller than the list", () =>
    Effect.gen(function*() {
      const store = yield* ProviderStore
      yield* store.replaceAll([github, fly, vercel])
      const play = yield* HtmlPlay.make(ProviderBackup, { providers: [github, fly, vercel] })
      yield* play.click(HtmlLocator.role("button", { name: "Import" }))
      yield* TestFiles.choose([exported([{ ...fly, name: "Fly.io Inc" }])])
      yield* play.expect(HtmlLocator.role("radiogroup", { name: "How to import backup.json" })).toExist()
      yield* play.expect(radio(/^Add to my list/)).toBeChecked()
      yield* play.expect(HtmlLocator.role("button", { name: "Add to my list" })).toExist()

      // Arrow keys move the choice, as the group's own keyboard does.
      yield* play.keydown(radio(/^Add to my list/), "ArrowDown")
      yield* play.expect(radio(/^Replace my list/)).toBeChecked()
      yield* play.expect(HtmlLocator.role("button", { name: "Replace my list" })).toExist()
      yield* play.keydown(radio(/^Replace my list/), "ArrowUp")
      yield* play.expect(radio(/^Add to my list/)).toBeChecked()

      yield* play.click(HtmlLocator.role("button", { name: "Add to my list" }))
      assert.deepStrictEqual(yield* store.list, [github, { ...fly, name: "Fly.io Inc" }, vercel])
    }))

  it.effect("keeps both choices when an add fails on an unreadable list, so Replace can recover it", () =>
    Effect.gen(function*() {
      const kv = yield* KeyValueStore.KeyValueStore
      yield* kv.set("hearsay/providers", "{corrupt")
      const play = yield* HtmlPlay.make(ProviderBackup, { providers: [github, fly, vercel] })
      yield* play.click(HtmlLocator.role("button", { name: "Import" }))
      yield* TestFiles.choose([exported([fly])])
      yield* play.click(radio(/^Add to my list/))
      yield* play.click(HtmlLocator.role("button", { name: "Add to my list" }))
      yield* play.expect(HtmlLocator.role("alert")).toHaveText("Couldn't read the saved providers. It isn't JSON.")
      yield* play.expect(radio(/^Replace my list/)).toExist()
      yield* play.click(radio(/^Replace my list/))
      yield* play.click(HtmlLocator.role("button", { name: "Replace my list" }))
      assert.deepStrictEqual(yield* (yield* ProviderStore).list, [fly])
      assert.strictEqual(yield* kv.get("hearsay/providers-unreadable"), "{corrupt")
    }))

  // The page's list is the one it loaded: another tab may have saved since.
  it.effect("adds to a list saved elsewhere when the first screen still shows none", () =>
    Effect.gen(function*() {
      const store = yield* ProviderStore
      yield* store.replaceAll([])
      const play = yield* HtmlPlay.make(ProviderBackup, { providers: [], importOnly: true })
      yield* store.replaceAll([github, vercel])
      yield* play.click(HtmlLocator.role("button", { name: "Import a list" }))
      yield* TestFiles.choose([exported([fly])])
      yield* play.expect(HtmlLocator.role("radiogroup")).toBeAbsent()
      yield* play.click(HtmlLocator.role("button", { name: "Import" }))
      assert.deepStrictEqual(yield* store.list, [github, vercel, fly])
    }))

  it.effect("replaces the list with the file when Replace is picked, and counts what goes", () =>
    Effect.gen(function*() {
      const store = yield* ProviderStore
      yield* store.replaceAll([github, fly, vercel])
      const play = yield* HtmlPlay.make(ProviderBackup, { providers: [github, fly, vercel] })
      yield* play.click(HtmlLocator.role("button", { name: "Import" }))
      yield* TestFiles.choose([exported([{ ...fly, name: "Fly.io Inc" }])])
      yield* play.expect(HtmlLocator.role("radio", { name: /^Replace my list.*1 updated · 2 removed/ })).toExist()
      yield* play.click(radio(/^Replace my list/))
      yield* play.click(HtmlLocator.role("button", { name: "Replace my list" }))
      assert.deepStrictEqual(yield* store.list, [{ ...fly, name: "Fly.io Inc" }])
    }))
})

// The read Command decodes with the codec the store uses, on real files.
describe("ReadProviderFile", () => {
  const read = (file: File) => ReadProviderFile.make({ file }).effect

  it.effect("decodes an exported list", () =>
    Effect.gen(function*() {
      assert.deepStrictEqual(
        yield* read(exported([github, fly])),
        ProviderBackupMessage.ReadProviderFile({ name: "backup.json", providers: [github, fly] })
      )
    }))

  it.effect("decodes a list saved before versions", () =>
    Effect.gen(function*() {
      assert.deepStrictEqual(
        yield* read(jsonFile(JSON.stringify([fly]))),
        ProviderBackupMessage.ReadProviderFile({ name: "backup.json", providers: [fly] })
      )
    }))

  it.effect("refuses files that aren't a provider list hearsay can read, saying why", () =>
    Effect.gen(function*() {
      const cases: ReadonlyArray<readonly [string, string]> = [
        ["{oops", "It isn't JSON."],
        ['{"name":"hearsay","private":true}', "It isn't a hearsay provider list."],
        [JSON.stringify({ format: providerListFormat, version: 3, providers: [] }), "It was saved by a newer version of hearsay."]
      ]
      for (const [body, message] of cases) {
        assert.deepStrictEqual(
          yield* read(jsonFile(body)),
          ProviderBackupMessage.RejectedProviderFile({ name: "backup.json", message })
        )
      }
      const duplicate = yield* read(exported([fly, fly]))
      assert.strictEqual(duplicate._tag, "RejectedProviderFile")
      assert.include(duplicate._tag === "RejectedProviderFile" ? duplicate.message : "", 'share the id "fly-io"')
    }))
})

// Export and import over the store the browser uses, with `localStorage`
// in memory and `TestFiles` recording downloads.
const BackupTest = Layer.mergeAll(ExportProviders.layer, ImportProviders.layer).pipe(
  Layer.provideMerge(ProviderStore.layerKeyValueStore),
  Layer.provideMerge(Layer.merge(KeyValueStore.layerMemory, TestFiles.layer))
)

layer(BackupTest, { buildPerTest: true })("ExportProviders and ImportProviders", (it) => {
  it.effect("export downloads a dated, versioned file that imports back to the same list", () =>
    Effect.gen(function*() {
      const store = yield* ProviderStore
      yield* store.replaceAll([github, fly])
      assert.deepStrictEqual(
        yield* ExportProviders.make({ ids: [github.id, fly.id] }).effect,
        ExportDialogMessage.ExportedProviders()
      )
      const [file] = yield* TestFiles.downloads
      assert.strictEqual(file?.name, "hearsay-providers-1970-01-01.json")
      assert.strictEqual(file?.type, "application/json")
      const text = yield* HtmlFiles.readAsText(file!)
      assert.deepStrictEqual(JSON.parse(text), { format: providerListFormat, version: 1, providers: [github, fly] })

      yield* store.replaceAll([])
      const read = yield* ReadProviderFile.make({ file: file! }).effect
      assert.strictEqual(read._tag, "ReadProviderFile")
      if (read._tag !== "ReadProviderFile") return
      assert.deepStrictEqual(
        yield* ImportProviders.make({ providers: read.providers, mode: "replace" }).effect,
        ProviderBackupMessage.SucceededImportProviders()
      )
      assert.deepStrictEqual(yield* store.list, [github, fly])
    }))

  it.effect("import replaces the list rather than merging into it", () =>
    Effect.gen(function*() {
      const store = yield* ProviderStore
      yield* store.replaceAll([github])
      yield* ImportProviders.make({ providers: [fly], mode: "replace" }).effect
      assert.deepStrictEqual(yield* store.list, [fly])
    }))

  it.effect("import added to the list keeps the providers the file doesn't mention", () =>
    Effect.gen(function*() {
      const store = yield* ProviderStore
      yield* store.replaceAll([github, fly])
      yield* ImportProviders.make({ providers: [{ ...github, name: "GitHub Inc" }], mode: "add" }).effect
      assert.deepStrictEqual(yield* store.list, [{ ...github, name: "GitHub Inc" }, fly])
    }))

  it.effect("an add into an unreadable list says why and changes nothing, so a replace can recover it", () =>
    Effect.gen(function*() {
      const kv = yield* KeyValueStore.KeyValueStore
      yield* kv.set("hearsay/providers", "{corrupt")
      assert.deepStrictEqual(
        yield* ImportProviders.make({ providers: [fly], mode: "add" }).effect,
        ProviderBackupMessage.FailedImportProviders({ message: "Couldn't read the saved providers. It isn't JSON." })
      )
      assert.strictEqual(yield* kv.get("hearsay/providers"), "{corrupt")
      assert.strictEqual(yield* kv.get("hearsay/providers-unreadable"), undefined)
    }))

  it.effect("import recovers an unreadable saved list and keeps a copy of it", () =>
    Effect.gen(function*() {
      const kv = yield* KeyValueStore.KeyValueStore
      yield* kv.set("hearsay/providers", "{corrupt")
      assert.deepStrictEqual(
        yield* ExportProviders.make({ ids: [fly.id] }).effect,
        ExportDialogMessage.FailedExport({ message: "Couldn't read the saved providers. It isn't JSON." })
      )
      assert.deepStrictEqual(yield* TestFiles.downloads, [])
      yield* ImportProviders.make({ providers: [fly], mode: "replace" }).effect
      assert.deepStrictEqual(yield* (yield* ProviderStore).list, [fly])
      assert.strictEqual(yield* kv.get("hearsay/providers-unreadable"), "{corrupt")
    }))
})

// A store that refuses every write, as a full or blocked `localStorage` would.
const RefusingStore = Layer.succeed(
  ProviderStore,
  ProviderStore.of({
    list: Effect.succeed([github]),
    replaceAll: () => Effect.fail(new ProviderStoreError({ message: "Storage is full" })),
    save: () => Effect.fail(new ProviderStoreError({ message: "Storage is full" })),
    remove: () => Effect.fail(new ProviderStoreError({ message: "Storage is full" }))
  })
)

layer(ImportProviders.layer.pipe(Layer.provide(RefusingStore)))("ImportProviders on a full store", (it) => {
  it.effect("answers with the reason instead of failing", () =>
    Effect.gen(function*() {
      assert.deepStrictEqual(
        yield* ImportProviders.make({ providers: [fly], mode: "replace" }).effect,
        ProviderBackupMessage.FailedImportProviders({ message: "Storage is full" })
      )
    }))
})
