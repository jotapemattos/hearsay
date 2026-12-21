import { Provider } from "@hearsay/core/domain/Provider"
import defaultProviders from "@hearsay/core/providers/defaultProviders.json" with { type: "json" }
import { Schema } from "effect"

const byId = new Map(
  Schema.decodeUnknownSync(Schema.Array(Provider))(defaultProviders).map((provider) => [provider.id, provider])
)

// The providers offered to an empty list: three of the default ones, filed in
// one folder since they're all the user has.
export const starterProviders: ReadonlyArray<Provider> = ["github", "claude", "cloudflare"].flatMap((id) => {
  const provider = byId.get(id)
  return provider === undefined ? [] : [{ ...provider, group: "work" }]
})
