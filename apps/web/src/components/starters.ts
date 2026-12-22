import { Provider } from "@hearsay/core/domain/Provider"
import defaultProviders from "@hearsay/core/providers/defaultProviders.json" with { type: "json" }
import { Schema } from "effect"

const byId = new Map(
  Schema.decodeUnknownSync(Schema.Array(Provider))(defaultProviders).map((provider) => [provider.id, provider])
)

// The providers offered to an empty list: three of the default ones, without
// the groups the default list files them under.
export const starterProviders: ReadonlyArray<Provider> = ["github", "claude", "cloudflare"].flatMap((id) => {
  const provider = byId.get(id)
  if (provider === undefined) return []
  const { group: _, ...ungrouped } = provider
  return [ungrouped]
})
