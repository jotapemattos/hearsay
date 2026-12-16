import { assert, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { AsyncResult } from "effect/reactivity"
import { TestClock } from "effect/testing"
import { TestQuery } from "effect/ui/testing"
import { StatusSource } from "../status/services/StatusSource.ts"
import { FakeNetwork, json, summary } from "../testing/FakeNetwork.ts"
import { Timelines } from "../timelines/services/Timelines.ts"
import { WatchReported } from "./WatchReported.ts"

const args = { page: { kind: "statuspage", statusUrl: "https://status.example.com" } } as const

// The real query over the real Statuspage source, with the network faked.
// `TestQuery.layer` is a query cache whose connectivity a test can switch.
const WatchReportedTest = WatchReported.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(StatusSource.layerLive, Timelines.layerMemory())),
  Layer.provideMerge(FakeNetwork.layer(() => json(summary()))),
  Layer.provideMerge(TestQuery.layer())
)

const samples = Effect.map(WatchReported.peek(args), (result) =>
  AsyncResult.isSuccess(result) ? result.value.samples.map((sample) => sample._tag) : [])

// Lets the stream's fiber take the sample the clock just released.
const settle = Effect.repeat(Effect.yieldNow, { times: 10 })

layer(WatchReportedTest, { buildPerTest: true })("WatchReported", (it) => {
  it.effect("reads at once, then every 60 seconds", () =>
    Effect.gen(function*() {
      yield* WatchReported.get(args)
      assert.deepStrictEqual(yield* samples, ["Reported"])
      yield* TestClock.adjust("59 seconds")
      yield* settle
      assert.deepStrictEqual(yield* samples, ["Reported"])
      yield* TestClock.adjust("1 second")
      yield* settle
      assert.deepStrictEqual(yield* samples, ["Reported", "Reported"])
    }))

  // Why it's a stream and not a query with `refetchInterval`: those stop
  // while the browser is offline, and offline is what hearsay must show.
  it.effect("keeps polling offline, recording each failure", () =>
    Effect.gen(function*() {
      yield* WatchReported.get(args)
      yield* TestQuery.setOnline(false)
      yield* (yield* FakeNetwork).setOnline(false)
      yield* TestClock.adjust("120 seconds")
      yield* settle
      assert.deepStrictEqual(yield* samples, ["Reported", "ReportFailed", "ReportFailed"])
      const latest = yield* Effect.map(WatchReported.peek(args), (result) =>
        AsyncResult.isSuccess(result) ? result.value.samples.at(-1) : undefined)
      assert.strictEqual(latest?._tag === "ReportFailed" && latest.error._tag, "NetworkError")
    }))

  // Retry invalidates the entry: the stream restarts and reads at once, and
  // the history it built so far stays.
  it.effect("continues the timeline when restarted", () =>
    Effect.gen(function*() {
      yield* WatchReported.get(args)
      yield* TestClock.adjust("60 seconds")
      yield* settle
      yield* WatchReported.invalidate(args)
      yield* WatchReported.get(args)
      yield* settle
      assert.deepStrictEqual(yield* samples, ["Reported", "Reported", "Reported"])
    }))
})
