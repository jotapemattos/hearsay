import { type Provider, ProviderStoreError } from "@hearsay/core/domain/Provider"
import { providerListFormat } from "@hearsay/core/domain/ProviderList"
import { ProviderStore } from "@hearsay/core/providers/services/ProviderStore"
import { assert, describe, it, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { KeyValueStore } from "effect/persistence"
import { HtmlFiles } from "effect/ui/html"
import { TestFiles } from "effect/ui/html/testing"
import { Story } from "effect/ui/testing"
import {
  BackupDialog,
  ExportProviders,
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
  probeUrl: "https://api.github.com"
}
const fly: Provider = { id: "fly-io", name: "Fly.io", group: "side projects", kind: "statuspage", statusUrl: "https://status.flyio.net" }

const jsonFile = (body: string, name = "backup.json") => new File([body], name, { type: "application/json" })
const exported = (providers: ReadonlyArray<Provider>) =>
  jsonFile(JSON.stringify({ format: providerListFormat, version: 1, providers }))

describe("ProviderBackup", () => {
  it.effect("picks a file, reads it, asks before replacing, and closes once replaced", () =>
    Effect.gen(function*() {
      const file = exported([fly])
      const s = yield* Story.make(ProviderBackup, { count: 2 })
      s.send(ProviderBackupMessage.ClickedImport())
        .resolve(HtmlFiles.Pick, { opened: true, files: [file] })
        .expectExact(ReadProviderFile.make({ file }))
      assert.deepStrictEqual(s.model.dialog, BackupDialog.Reading({ name: "backup.json" }))
      s.resolve(ReadProviderFile, ProviderBackupMessage.ReadProviderFile({ name: "backup.json", providers: [fly] }))
      assert.deepStrictEqual(s.model.dialog, BackupDialog.Confirming({ name: "backup.json", providers: [fly] }))
      s.send(ProviderBackupMessage.ClickedConfirmImport())
        .expectExact(ImportProviders.make({ providers: [fly] }))
        .resolve(ImportProviders, ProviderBackupMessage.SucceededImportProviders())
      assert.deepStrictEqual(s.model.dialog, BackupDialog.Closed())
    }))

  it.effect("changes nothing when the picker closes without a file", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ProviderBackup, { count: 2 })
      s.send(ProviderBackupMessage.ClickedImport())
        .resolve(HtmlFiles.Pick, { opened: true, files: [] })
        .expectNone()
      assert.deepStrictEqual(s.model.dialog, BackupDialog.Closed())
    }))

  it.effect("says why a file was refused, and replaces nothing", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ProviderBackup, { count: 2 })
      s.send(ProviderBackupMessage.ChoseFiles({ files: [jsonFile("nope", "notes.txt")] }))
        .resolve(ReadProviderFile, ProviderBackupMessage.RejectedProviderFile({ name: "notes.txt", message: "It isn't JSON." }))
        .expectNone()
      assert.deepStrictEqual(
        s.model.dialog,
        BackupDialog.Problem({ title: "Couldn't import notes.txt", message: "It isn't JSON." })
      )
      s.send(ProviderBackupMessage.RequestedCloseBackupDialog())
      assert.deepStrictEqual(s.model.dialog, BackupDialog.Closed())
    }))

  it.effect("keeps the dialog open with the reason when replacing fails", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ProviderBackup, { count: 0 })
      s.send(ProviderBackupMessage.ReadProviderFile({ name: "backup.json", providers: [fly] }))
        .send(ProviderBackupMessage.ClickedConfirmImport())
        .resolve(ImportProviders, ProviderBackupMessage.FailedImportProviders({ message: "Storage is full" }))
      assert.strictEqual(s.model.dialog._tag, "Confirming")
      assert.strictEqual(s.model.problem, "Storage is full")
    }))

  it.effect("exports on a click, and shows why an export failed", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ProviderBackup, { count: 2 })
      s.send(ProviderBackupMessage.ClickedExport())
        .expectExact(ExportProviders.make())
        .resolve(ExportProviders, ProviderBackupMessage.FailedExport({ message: "Couldn't read the saved providers." }))
      assert.strictEqual(s.model.dialog._tag, "Problem")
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
      assert.deepStrictEqual(yield* ExportProviders.make().effect, ProviderBackupMessage.ExportedProviders())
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
        yield* ImportProviders.make({ providers: read.providers }).effect,
        ProviderBackupMessage.SucceededImportProviders()
      )
      assert.deepStrictEqual(yield* store.list, [github, fly])
    }))

  it.effect("import replaces the list rather than merging into it", () =>
    Effect.gen(function*() {
      const store = yield* ProviderStore
      yield* store.replaceAll([github])
      yield* ImportProviders.make({ providers: [fly] }).effect
      assert.deepStrictEqual(yield* store.list, [fly])
    }))

  it.effect("import recovers an unreadable saved list and keeps a copy of it", () =>
    Effect.gen(function*() {
      const kv = yield* KeyValueStore.KeyValueStore
      yield* kv.set("hearsay/providers", "{corrupt")
      assert.deepStrictEqual(
        yield* ExportProviders.make().effect,
        ProviderBackupMessage.FailedExport({ message: "Couldn't read the saved providers. It isn't JSON." })
      )
      assert.deepStrictEqual(yield* TestFiles.downloads, [])
      yield* ImportProviders.make({ providers: [fly] }).effect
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
        yield* ImportProviders.make({ providers: [fly] }).effect,
        ProviderBackupMessage.FailedImportProviders({ message: "Storage is full" })
      )
    }))
})
