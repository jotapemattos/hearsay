import { StatusPage } from "#domain/Provider"
import { WatchReported } from "#queries/WatchReported"
import { Effect } from "effect"
import { Command } from "effect/ui"

// Reads a status page again now. The body does nothing: `invalidates`
// restarts the page's watch stream when the run ends, and the stream reads
// at once. Its history lives in `Timelines`, so the restart keeps it.
// Without `success` the Command is silent, so every host can issue it as is.
export class RetryReportedStatus extends Command.Service<RetryReportedStatus>()(
  "status/RetryReportedStatus",
  {
    args: { page: StatusPage },
    invalidates: ({ page }) => [WatchReported.entry({ page })]
  }
) {
  static readonly layer = this.toLayer(Effect.succeed(() => Effect.void))
}
