import { Layer } from "effect"
import { Query } from "effect/ui"
import { RetryReportedStatus } from "./commands/RetryReportedStatus.ts"
import { type Dataset, datasetLayer } from "./datasets/Dataset.ts"
import { CheckProbeAddress } from "./queries/CheckProbeAddress.ts"
import { InspectStatusPage } from "./queries/InspectStatusPage.ts"
import { ListProviders } from "./queries/ListProviders.ts"
import { WatchProbes } from "./queries/WatchProbes.ts"
import { WatchReported } from "./queries/WatchReported.ts"

// What every host provides once, above all its screens: the dataset's
// services, a query cache with its open poll streams, the shared queries and
// the Retry Command. Provided above the screens, moving between them keeps
// every stream and every sample; provided per screen, each would poll on
// its own. Hosts add their own Commands on top.
export const workspaceLayer = (dataset: Dataset) =>
  Layer.mergeAll(
    ListProviders.layer,
    WatchReported.layer,
    WatchProbes.layer,
    InspectStatusPage.layer,
    CheckProbeAddress.layer,
    RetryReportedStatus.layer
  ).pipe(Layer.provideMerge(Layer.merge(datasetLayer(dataset), Query.layer())))
