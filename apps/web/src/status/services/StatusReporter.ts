import type { FetchError } from "#domain/FetchError"
import type { StatusPage } from "#domain/Provider"
import type { ReportedStatus } from "#domain/ReportedStatus"
import type { Effect } from "effect"

// Reports what a status page claims. `StatusSource` and each
// kind's own source, such as `StatuspageSource`, are reporters.
export interface StatusReporter {
  reported(page: StatusPage): Effect.Effect<ReportedStatus, FetchError>
}
