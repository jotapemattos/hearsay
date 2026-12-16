import { FetchError } from "#domain/FetchError"
import { Provider } from "#domain/Provider"
import { ReportedStatus } from "#domain/ReportedStatus"
import { Effect } from "effect"
import { Query } from "effect/ui"
import { StatusSource } from "../status/services/StatusSource.ts"

// What a provider's status page claims. One cache entry per provider, shared
// by every component that shows it. `toLayer` captures the StatusSource when
// the Layer is built, so components require only `GetReportedStatus`.
export class GetReportedStatus extends Query.Service<GetReportedStatus>()(
  "status/GetReportedStatus",
  {
    args: { provider: Provider },
    success: ReportedStatus,
    error: FetchError,
    staleTime: "30 seconds"
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const source = yield* StatusSource
      return ({ provider }) => source.reported(provider)
    })
  )
}
