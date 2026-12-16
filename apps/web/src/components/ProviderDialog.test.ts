import { type Provider, ProviderStoreError } from "@hearsay/core/domain/Provider"
import { assert, describe, it, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { Story } from "effect/ui/testing"
import { ProviderStore } from "@hearsay/core/providers/services/ProviderStore"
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
layer(SaveProvider.layer.pipe(Layer.provideMerge(ProviderStore.layerMemory([github]))), { buildPerTest: true })(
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
        assert.deepStrictEqual((yield* (yield* ProviderStore).list).map(({ id }) => id), ["github", "github-2"])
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

layer(SaveProvider.layer.pipe(Layer.provide(RefusingStore)))("SaveProvider on a full store", (it) => {
  it.effect("answers with the reason instead of failing", () =>
    Effect.gen(function*() {
      const draft = { name: "Fly.io", group: "work", statusUrl: "https://status.flyio.net" }
      assert.deepStrictEqual(
        yield* SaveProvider.make({ id: null, draft }).effect,
        ProviderDialogMessage.FailedSaveProvider({ message: "Storage is full" })
      )
    }))
})
