import type { FetchError } from "#domain/FetchError"
import { BlockedStatusPage, type ProviderKind, UnreachableStatusPage, UnreadableStatusPage } from "#domain/Provider"
import type { ReportedStatus } from "#domain/ReportedStatus"
import { Context, Duration, Effect, Layer, Result } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { BetterStackSource } from "./BetterStackSource.ts"
import { CachetSource } from "./CachetSource.ts"
import { InstatusSource } from "./InstatusSource.ts"
import type { StatusReporter } from "./StatusReporter.ts"
import { StatuspageSource } from "./StatuspageSource.ts"
import { StatuspalSource } from "./StatuspalSource.ts"

// The order kinds are tried in when more than one answers: most pages are
// Statuspage, and its API is the most specific.
const kinds: ReadonlyArray<ProviderKind> = ["statuspage", "betterstack", "instatus", "cachet", "statuspal"]

// A page read once to learn what it is: its platform and what it says.
export interface InspectedPage {
  readonly kind: ProviderKind
  readonly status: ReportedStatus
}

export type StatusPageRefusal = UnreadableStatusPage | BlockedStatusPage | UnreachableStatusPage

interface Detector {
  // Which platform a page runs on, found by reading it as every kind at
  // once and keeping the first, in `kinds` order, that decodes.
  detect(statusUrl: string): Effect.Effect<ProviderKind, StatusPageRefusal>
  // The same read, keeping what the page said: for showing it before saving.
  inspect(statusUrl: string): Effect.Effect<InspectedPage, StatusPageRefusal>
}

// Whether anything answers at `url`, whatever it says. A `no-cors` request
// completes even where the browser won't let us read the answer.
const answers = (client: HttpClient.HttpClient, url: string) =>
  client.execute(HttpClientRequest.get(url)).pipe(
    Effect.timeout(Duration.seconds(10)),
    Effect.isSuccess,
    Effect.provideService(FetchHttpClient.RequestInit, { mode: "no-cors", cache: "no-store" }),
    Effect.provideService(HttpClient.TracerPropagationEnabled, false)
  )

// Where a provider's claimed status comes from. Queries only ever ask this
// service. Each provider kind has its own source with its own tag, such as
// `StatuspageSource`, and `layer` routes each provider to its kind's source.
export class StatusSource extends Context.Service<StatusSource, StatusReporter & Detector>()(
  "hearsay/status/StatusSource"
) {
  // `satisfies` a `Record` over every kind: adding a kind to `ProviderKind` is a type
  // error here until its source is wired in.
  static readonly layer = Layer.effect(
    StatusSource,
    Effect.gen(function*() {
      const client = yield* HttpClient.HttpClient
      const sources = {
        statuspage: yield* StatuspageSource,
        betterstack: yield* BetterStackSource,
        instatus: yield* InstatusSource,
        cachet: yield* CachetSource,
        statuspal: yield* StatuspalSource
      } satisfies Record<ProviderKind, StatusReporter>
      const inspect = Effect.fn("StatusSource.inspect")(function*(statusUrl: string) {
        const results = yield* Effect.forEach(
          kinds,
          (kind) => Effect.result(sources[kind].reported({ kind, statusUrl })),
          { concurrency: "unbounded" }
        )
        const index = results.findIndex(Result.isSuccess)
        const found = results[index]
        if (found !== undefined && Result.isSuccess(found)) return { kind: kinds[index]!, status: found.success }
        // Every kind failed. If none failed to connect, the page is on no
        // platform we read.
        const unreachable = results.some((result) =>
          Result.isFailure(result) && (result.failure._tag === "NetworkError" || result.failure._tag === "Timeout")
        )
        if (!unreachable) return yield* new UnreadableStatusPage({ url: statusUrl })
        // Some couldn't connect. A browser reports a read it refuses the same
        // way as no connection, so ask whether the page itself answers.
        return yield* (yield* answers(client, statusUrl))
          ? new BlockedStatusPage({ url: statusUrl })
          : new UnreachableStatusPage({ url: statusUrl })
      })
      return StatusSource.of({
        reported: (page) => sources[page.kind].reported(page),
        detect: (statusUrl) => Effect.map(inspect(statusUrl), ({ kind }) => kind),
        inspect
      })
    })
  )

  // Every kind's live source, talking to the real status pages. Requires
  // only an `HttpClient`, which the entry module provides.
  static readonly layerLive = StatusSource.layer.pipe(
    Layer.provide([StatuspageSource.layer, BetterStackSource.layer, InstatusSource.layer, CachetSource.layer, StatuspalSource.layer])
  )

  // Answers from a table keyed by status page URL instead of the network,
  // for the dev fixtures and tests. A page missing from the table never
  // answers, so its row stays in its loading state.
  static readonly layerFixture = (
    answers: ReadonlyMap<string, Effect.Effect<ReportedStatus, FetchError>>
  ) =>
    Layer.succeed(
      StatusSource,
      StatusSource.of({
        reported: (page) => answers.get(page.statusUrl) ?? Effect.never,
        // A page in the table is a Statuspage; any other can't be read.
        detect: (statusUrl) =>
          answers.has(statusUrl)
            ? Effect.succeed("statuspage" as const)
            : Effect.fail(new UnreadableStatusPage({ url: statusUrl })),
        inspect: (statusUrl) => {
          const answer = answers.get(statusUrl)
          return answer === undefined
            ? Effect.fail(new UnreadableStatusPage({ url: statusUrl }))
            : answer.pipe(
              Effect.map((status) => ({ kind: "statuspage" as const, status })),
              Effect.mapError(() => new UnreachableStatusPage({ url: statusUrl }))
            )
        }
      })
    )
}
