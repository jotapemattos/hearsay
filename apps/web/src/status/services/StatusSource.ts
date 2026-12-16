import type { FetchError } from "#domain/FetchError"
import type { ProviderKind } from "#domain/Provider"
import type { ReportedStatus } from "#domain/ReportedStatus"
import { Context, Effect, Layer } from "effect"
import type { StatusReporter } from "./StatusReporter.ts"
import { StatuspageSource } from "./StatuspageSource.ts"

// Where a provider's claimed status comes from. Queries only ever ask this
// service. Each provider kind has its own source with its own tag, such as
// `StatuspageSource`, and `layer` routes each provider to its kind's source.
export class StatusSource extends Context.Service<StatusSource, StatusReporter>()(
  "hearsay/status/StatusSource"
) {
  // `satisfies` a `Record` over every kind: adding a kind to `ProviderKind` is a type
  // error here until its source is wired in.
  static readonly layer = Layer.effect(
    StatusSource,
    Effect.gen(function*() {
      const sources = {
        statuspage: yield* StatuspageSource
      } satisfies Record<ProviderKind, StatusReporter>
      return StatusSource.of({
        reported: (page) => sources[page.kind].reported(page)
      })
    })
  )

  // Every kind's live source, talking to the real status pages. Requires
  // only an `HttpClient`, which the entry module provides.
  static readonly layerLive = StatusSource.layer.pipe(Layer.provide(StatuspageSource.layer))

  // Answers from a table keyed by status page URL instead of the network,
  // for the dev fixtures and tests. A page missing from the table never
  // answers, so its row stays in its loading state.
  static readonly layerFixture = (
    answers: ReadonlyMap<string, Effect.Effect<ReportedStatus, FetchError>>
  ) =>
    Layer.succeed(
      StatusSource,
      StatusSource.of({
        reported: (page) => answers.get(page.statusUrl) ?? Effect.never
      })
    )
}
