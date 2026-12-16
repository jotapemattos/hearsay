import type { FetchError } from "#domain/FetchError"
import type { Provider } from "#domain/Provider"
import type { ReportedStatus } from "#domain/ReportedStatus"
import type { Effect } from "effect"

// Reports what a provider's status page claims. `StatusSource` and each
// kind's own source, such as `StatuspageSource`, are reporters.
export interface StatusReporter {
  reported(provider: Provider): Effect.Effect<ReportedStatus, FetchError>
}
