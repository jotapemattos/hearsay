import { assert, layer } from "@effect/vitest"
import { DateTime, Effect, Layer } from "effect"
import { AsyncResult } from "effect/reactivity"
import { TestClock } from "effect/testing"
import { TestQuery } from "effect/ui/testing"
import { Prober } from "../probes/services/Prober.ts"
import { FakeNetwork } from "../testing/FakeNetwork.ts"
import { Timelines } from "../timelines/services/Timelines.ts"
import { WatchProbes } from "./WatchProbes.ts"

const args = { url: "https://api.example.com" }

// Lets browsers read its status until the first minute is over.
const closing = Layer.unwrap(Effect.gen(function*() {
  const clock = yield* TestClock.testClockWith(Effect.succeed)
  return FakeNetwork.layer(() =>
    clock.currentTimeMillisUnsafe() < 60_000 ? new Response(null, { status: 401 }) : "unreadable"
  )
}))

const WatchProbesTest = WatchProbes.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(Prober.layerFetch, Timelines.layerMemory())),
  Layer.provideMerge(closing),
  Layer.provideMerge(TestQuery.layer())
)

const probes = Effect.map(WatchProbes.peek(args), (result) => AsyncResult.isSuccess(result) ? result.value.probes : [])

// Lets the stream's fiber take the sample the clock just released.
const settle = Effect.repeat(Effect.yieldNow, { times: 10 })

layer(WatchProbesTest, { buildPerTest: true })("WatchProbes", (it) => {
  it.effect("records statuses, then when they stopped being readable", () =>
    Effect.gen(function*() {
      yield* WatchProbes.get(args)
      for (let i = 0; i < 3; i++) {
        yield* TestClock.adjust("30 seconds")
        yield* settle
      }
      const at = (millis: number) => DateTime.makeUnsafe(millis)
      assert.deepStrictEqual(yield* probes, [
        { _tag: "ProbeOk", at: at(0), latencyMillis: 0, status: 401 },
        { _tag: "ProbeOk", at: at(30_000), latencyMillis: 0, status: 401 },
        { _tag: "ProbeReachable", at: at(60_000), latencyMillis: 0, lastReadAt: at(30_000) },
        { _tag: "ProbeReachable", at: at(90_000), latencyMillis: 0, lastReadAt: at(30_000) }
      ])
    }))
})
