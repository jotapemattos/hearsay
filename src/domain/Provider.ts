import { Schema } from "effect"

// How a provider publishes its status. Each kind has its own StatusSource
// Layer; only Atlassian Statuspage exists so far.
export const ProviderKind = Schema.Literals(["statuspage"])
export type ProviderKind = typeof ProviderKind.Type

export const Provider = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  group: Schema.String,
  kind: ProviderKind,
  // The status page's base URL, e.g. https://www.githubstatus.com
  statusUrl: Schema.String,
  // A URL of the service itself that our own probes hit.
  probeUrl: Schema.optionalKey(Schema.String)
})
export type Provider = typeof Provider.Type
