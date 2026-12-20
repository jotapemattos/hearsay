import { BlockedStatusPage, ProviderKind, UnreachableStatusPage, UnreadableStatusPage } from "#domain/Provider"
import { ReportedStatus } from "#domain/ReportedStatus"
import { Effect, Schema } from "effect"
import { Query } from "effect/ui"
import { StatusSource } from "../status/services/StatusSource.ts"

// A status page read once, before it's saved: which platform it runs on and
// what it says. A read, so a query: answers are cached per address, so an
// answer about an earlier address is never shown for the current one.
export class InspectStatusPage extends Query.Service<InspectStatusPage>()(
  "providers/InspectStatusPage",
  {
    args: { statusUrl: Schema.String },
    success: Schema.Struct({ kind: ProviderKind, status: ReportedStatus }),
    error: Schema.Union([UnreadableStatusPage, BlockedStatusPage, UnreachableStatusPage]),
    staleTime: "1 minute"
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const source = yield* StatusSource
      return ({ statusUrl }) => source.inspect(statusUrl)
    })
  )
}
