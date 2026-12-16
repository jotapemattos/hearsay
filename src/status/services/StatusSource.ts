import type { FetchError } from "#domain/FetchError"
import type { Provider } from "#domain/Provider"
import type { ReportedStatus } from "#domain/ReportedStatus"
import { Context, type Effect } from "effect"

// Where a provider's claimed status comes from. Only the interface lives
// here; each provider kind implements it in a Layer of its own, such as
// `StatuspageSource.layer`, so queries and tests never depend on a vendor.
export class StatusSource extends Context.Service<StatusSource, {
  reported(provider: Provider): Effect.Effect<ReportedStatus, FetchError>
}>()("hearsay/status/StatusSource") {}
