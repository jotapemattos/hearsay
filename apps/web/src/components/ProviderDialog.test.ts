import { type Provider, ProviderStoreError, UnreadableStatusPage } from "@hearsay/core/domain/Provider"
import type { ReportedStatus } from "@hearsay/core/domain/ReportedStatus"
import { assert, describe, it, layer } from "@effect/vitest"
import { DateTime, Effect, Layer } from "effect"
import { Story } from "effect/ui/testing"
import { ProviderStore } from "@hearsay/core/providers/services/ProviderStore"
import { StatusSource } from "@hearsay/core/status/services/StatusSource"
import { platformRequestUrl, ProviderForm, statusUrlChecks, statusUrlProblem } from "@hearsay/core/providers/ProviderForm"
import { ProviderDialog, ProviderDialogEvents, ProviderDialogMessage, SaveProvider } from "./ProviderDialog.ts"

const github: Provider = {
  id: "github",
  name: "GitHub",
  group: "work",
  kind: "statuspage",
  statusUrl: "https://www.githubstatus.com",
  probeUrl: "https://api.github.com"
}
const fly: Provider = { id: "fly-io", name: "Fly.io", group: "work", kind: "statuspage", statusUrl: "https://status.flyio.net" }

// Status pages detection finds: the fixture source reads every page in its
// table as a Statuspage and refuses any other.
const readablePages = StatusSource.layerFixture(
  new Map([github.statusUrl, fly.statusUrl].map((url) => [url, Effect.never]))
)

const status: ReportedStatus = {
  indicator: "none",
  description: "All Systems Operational",
  components: [],
  incidents: [],
  updatedAt: DateTime.makeUnsafe(0)
}

const change = (name: "name" | "group" | "statusUrl" | "probeUrl", value: string) =>
  ProviderDialogMessage.ChangedProviderField({ name, value })

describe("ProviderDialog", () => {
  it.effect("adds a provider from what was typed, trimmed and without an empty probe", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ProviderDialog, { provider: null, groups: ["work"] })
      s.send(ProviderDialogMessage.RequestedOpenProviderDialog())
      // The group starts as the first one in use.
      assert.strictEqual(s.model.form.values.group, "work")
      s.send(change("name", " Fly.io "))
        .send(change("statusUrl", "https://status.flyio.net "))
        .loaded("inspected", { kind: "statuspage", status })
        .send(ProviderDialogMessage.SubmittedProviderForm())
        .expectExact(SaveProvider)
      assert.deepStrictEqual(s.pending[0]?.command.args, {
        id: null,
        draft: { name: "Fly.io", group: "work", statusUrl: "https://status.flyio.net" }
      })
      s.resolve(SaveProvider, ProviderDialogMessage.SucceededSaveProvider({ provider: fly }))
        .emitted(ProviderDialogEvents.Saved({ provider: fly }))
      assert.isFalse(s.model.open)
    }))

  it.effect("saves nothing while a field is wrong, and shows every error", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ProviderDialog, { provider: null, groups: [] })
      s.send(ProviderDialogMessage.RequestedOpenProviderDialog())
        .send(change("statusUrl", "status.flyio.net"))
        .send(ProviderDialogMessage.SubmittedProviderForm())
      assert.deepStrictEqual(s.pending, [])
      assert.isTrue(s.model.form.submitted)
      assert.isTrue(s.model.open)
    }))

  it.effect("edits keep the id, and a failed save stays open with the reason", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ProviderDialog, { provider: github, groups: ["work"] })
      s.send(ProviderDialogMessage.RequestedOpenProviderDialog())
      assert.strictEqual(s.model.form.values.probeUrl, "https://api.github.com")
      s.send(change("name", "GitHub Enterprise"))
        .send(ProviderDialogMessage.SubmittedProviderForm())
        .expectExact(SaveProvider)
      assert.deepStrictEqual(s.pending[0]?.command.args, {
        id: "github",
        draft: {
          name: "GitHub Enterprise",
          group: "work",
          statusUrl: "https://www.githubstatus.com",
          probeUrl: "https://api.github.com"
        }
      })
      s.resolve(SaveProvider, ProviderDialogMessage.FailedSaveProvider({ message: "Storage is full" }))
      assert.strictEqual(s.model.problem, "Storage is full")
      assert.isTrue(s.model.open)
    }))

  it.effect("shows a page it can't read on the status page field, with a request link, until it's changed", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ProviderDialog, { provider: null, groups: ["work"] })
      s.send(ProviderDialogMessage.RequestedOpenProviderDialog())
        .send(change("name", "OpenBot"))
        .send(change("statusUrl", "https://status.openbot.run"))
        // The check passed, but the page refuses by the time it's saved.
        .loaded("inspected", { kind: "statuspage", status })
        .send(ProviderDialogMessage.SubmittedProviderForm())
        .expectExact(SaveProvider)
      const request = "https://github.com/jotapemattos/hearsay/issues/new?template=platform-request.yml"
      s.resolve(SaveProvider, ProviderDialogMessage.RejectedStatusUrl({ message: "hearsay can't read this page.", request }))
      const errors = () => {
        const field = ProviderForm.validate(s.model.form).fields.statusUrl
        return field._tag === "Invalid" ? field.errors : []
      }
      assert.deepStrictEqual(errors(), ["hearsay can't read this page."])
      assert.strictEqual(s.model.request, request)
      assert.isTrue(s.model.open)
      // Another field keeps the link; the page's own field drops it.
      s.send(change("name", "OpenBot status"))
      assert.strictEqual(s.model.request, request)
      s.send(change("statusUrl", "https://www.githubstatus.com"))
        .loaded("inspected", { kind: "statuspage", status })
      assert.deepStrictEqual(errors(), [])
      assert.isNull(s.model.request)
    }))

  it.effect("offers no request for a page it couldn't reach", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ProviderDialog, { provider: null, groups: ["work"] })
      s.send(ProviderDialogMessage.RequestedOpenProviderDialog())
        .send(change("name", "OpenBot"))
        .send(change("statusUrl", "https://status.openbot.run"))
        .loaded("inspected", { kind: "statuspage", status })
        .send(ProviderDialogMessage.SubmittedProviderForm())
        .expectExact(SaveProvider)
      s.resolve(SaveProvider, ProviderDialogMessage.RejectedStatusUrl({ message: "Couldn't reach this page…", request: null }))
      assert.isNull(s.model.request)
    }))

  // What the field says once the page is checked, as `view` derives it.
  const statusUrlField = (
    form: typeof ProviderForm.State.Type,
    inspected: Parameters<typeof statusUrlChecks>[0]
  ) => ProviderForm.validate(form, { statusUrl: statusUrlChecks(inspected) }).fields.statusUrl

  it.effect("reads the status page before saving and says what it found", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ProviderDialog, { provider: null, groups: ["work"] })
      s.send(ProviderDialogMessage.RequestedOpenProviderDialog())
        .send(change("statusUrl", "https://status.flyio.net"))
        .keepPending("inspected")
        .send(ProviderDialogMessage.LeftProviderField({ name: "statusUrl" }))
      assert.strictEqual(statusUrlField(s.model.form, s.queries.inspected)._tag, "Validating")
      s.loaded("inspected", { kind: "statuspage", status })
      assert.strictEqual(statusUrlField(s.model.form, s.queries.inspected)._tag, "Valid")
    }))

  it.effect("shows a page it can't read on the field before saving", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ProviderDialog, { provider: null, groups: ["work"] })
      s.send(ProviderDialogMessage.RequestedOpenProviderDialog())
        .send(change("statusUrl", "https://status.openbot.run"))
        .keepPending("inspected")
        .send(ProviderDialogMessage.LeftProviderField({ name: "statusUrl" }))
        .loadFailed("inspected", new UnreadableStatusPage({ url: "https://status.openbot.run" }))
      const field = statusUrlField(s.model.form, s.queries.inspected)
      assert.deepStrictEqual(field._tag === "Invalid" ? field.errors : [], [
        statusUrlProblem(new UnreadableStatusPage({ url: "https://status.openbot.run" }))
      ])
    }))

  it.effect("doesn't check an edit's own saved page, or an address that isn't one", () =>
    Effect.gen(function*() {
      const edit = yield* Story.make(ProviderDialog, { provider: github, groups: ["work"] })
      edit.send(ProviderDialogMessage.RequestedOpenProviderDialog())
      assert.strictEqual(edit.queries.inspected._tag, "Initial")
      const add = yield* Story.make(ProviderDialog, { provider: null, groups: ["work"] })
      add.send(ProviderDialogMessage.RequestedOpenProviderDialog()).send(change("statusUrl", "status.flyio"))
      assert.strictEqual(add.queries.inspected._tag, "Initial")
    }))

  it.effect("keeps a typed draft on a stray press outside, but Escape closes", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(ProviderDialog, { provider: null, groups: [] })
      s.send(ProviderDialogMessage.RequestedOpenProviderDialog())
        .send(change("name", "Fly"))
        .send(ProviderDialogMessage.RequestedCloseProviderDialog({ reason: "outside-press" }))
      assert.isTrue(s.model.open)
      s.send(ProviderDialogMessage.RequestedCloseProviderDialog({ reason: "escape-key" }))
      assert.isFalse(s.model.open)
    }))
})

// The Command's own body, over an in-memory store.
const instatusPage: Provider = { id: "railway", name: "Railway", group: "work", kind: "instatus", statusUrl: "https://status.railway.com" }

layer(
  SaveProvider.layer.pipe(Layer.provideMerge(Layer.merge(ProviderStore.layerMemory([github, instatusPage]), readablePages))),
  { buildPerTest: true }
)(
  "SaveProvider",
  (it) => {
    it.effect("gives a new provider an id that isn't taken", () =>
      Effect.gen(function*() {
        const draft = { name: "GitHub", group: "side projects", statusUrl: "https://www.githubstatus.com" }
        const result = yield* SaveProvider.make({ id: null, draft }).effect
        assert.deepStrictEqual(
          result,
          ProviderDialogMessage.SucceededSaveProvider({ provider: { ...draft, id: "github-2", kind: "statuspage" } })
        )
        assert.deepStrictEqual((yield* (yield* ProviderStore).list).map(({ id }) => id), ["github", "railway", "github-2"])
      }))

    it.effect("refuses a page on no platform it reads, and saves nothing", () =>
      Effect.gen(function*() {
        const draft = { name: "OpenBot", group: "work", statusUrl: "https://status.openbot.run" }
        const result = yield* SaveProvider.make({ id: null, draft }).effect
        assert.deepStrictEqual(
          result,
          ProviderDialogMessage.RejectedStatusUrl({
            message: statusUrlProblem(new UnreadableStatusPage({ url: draft.statusUrl })),
            request: platformRequestUrl(draft.statusUrl)
          })
        )
        assert.strictEqual((yield* (yield* ProviderStore).list).length, 2)
      }))

    // The fixture can't read Railway's page: an edit that asked would fail.
    it.effect("keeps the platform of an edit that keeps its address", () =>
      Effect.gen(function*() {
        const draft = { name: "Railway app", group: "work", statusUrl: instatusPage.statusUrl }
        assert.deepStrictEqual(
          yield* SaveProvider.make({ id: "railway", draft }).effect,
          ProviderDialogMessage.SucceededSaveProvider({ provider: { ...draft, id: "railway", kind: "instatus" } })
        )
      }))
  }
)

// A store that refuses every write, as a full or blocked `localStorage` would.
const RefusingStore = Layer.succeed(
  ProviderStore,
  ProviderStore.of({
    list: Effect.succeed([]),
    replaceAll: () => Effect.fail(new ProviderStoreError({ message: "Storage is full" })),
    save: () => Effect.fail(new ProviderStoreError({ message: "Storage is full" })),
    remove: () => Effect.fail(new ProviderStoreError({ message: "Storage is full" }))
  })
)

layer(SaveProvider.layer.pipe(Layer.provide([RefusingStore, readablePages])))("SaveProvider on a full store", (it) => {
  it.effect("answers with the reason instead of failing", () =>
    Effect.gen(function*() {
      const draft = { name: "Fly.io", group: "work", statusUrl: "https://status.flyio.net" }
      assert.deepStrictEqual(
        yield* SaveProvider.make({ id: null, draft }).effect,
        ProviderDialogMessage.FailedSaveProvider({ message: "Storage is full" })
      )
    }))
})
