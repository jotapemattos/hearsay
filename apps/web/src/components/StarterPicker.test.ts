import type { Provider } from "@hearsay/core/domain/Provider"
import { ProviderStore } from "@hearsay/core/providers/services/ProviderStore"
import { assert, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { AddStarterProviders, StarterPickerMessage } from "./StarterPicker.ts"

const fly: Provider = { id: "fly-io", name: "Fly.io", kind: "statuspage", statusUrl: "https://status.flyio.net" }
const github: Provider = {
  id: "github",
  name: "GitHub Enterprise",
  group: "work",
  kind: "statuspage",
  statusUrl: "https://www.githubstatus.com"
}

layer(AddStarterProviders.layer.pipe(Layer.provideMerge(ProviderStore.layerMemory([github, fly]))), { buildPerTest: true })(
  "AddStarterProviders",
  (it) => {
    // A first screen left open doesn't know what another tab has saved.
    it.effect("leaves a starter that's already saved as it is", () =>
      Effect.gen(function*() {
        assert.deepStrictEqual(
          yield* AddStarterProviders.make({ ids: ["github", "claude"], group: "" }).effect,
          StarterPickerMessage.SucceededAddStarters()
        )
        const list = yield* (yield* ProviderStore).list
        assert.deepStrictEqual(list.slice(0, 2), [github, fly])
        assert.deepStrictEqual(list.map(({ id }) => id), ["github", "fly-io", "claude"])
      }))
  }
)
