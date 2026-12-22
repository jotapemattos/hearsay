import { Schema } from "effect"
import { Query } from "effect/ui"

// How a provider publishes its status: the platform its page runs on. Each
// kind has its own StatusSource Layer. "statuspage" also covers pages that
// copy Atlassian's API, such as incident.io's and OpenStatus's.
export const ProviderKind = Schema.Literals(["statuspage", "betterstack", "instatus", "cachet", "statuspal"])
export type ProviderKind = typeof ProviderKind.Type

export const kindNames = {
  statuspage: "Atlassian Statuspage",
  betterstack: "Better Stack",
  instatus: "Instatus",
  cachet: "Cachet",
  statuspal: "Statuspal"
} satisfies Record<ProviderKind, string>

export const Provider = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  // The folder the user filed it under. Most providers have none.
  group: Schema.optionalKey(Schema.String),
  kind: ProviderKind,
  // The status page's base URL, e.g. https://www.githubstatus.com
  statusUrl: Schema.String,
  // A URL of the service itself that our own probes hit.
  probeUrl: Schema.optionalKey(Schema.String)
})
export type Provider = typeof Provider.Type

// Where a provider's claim is read: all a status source needs. Queries take
// this rather than the whole provider, so renaming a provider keeps its
// stream and history, while pointing it at another page starts fresh ones.
export const StatusPage = Schema.Struct({ kind: ProviderKind, statusUrl: Schema.String })
export type StatusPage = typeof StatusPage.Type

// The groups in use, in the order their first provider appears. A group
// exists only while a provider is filed under it.
export const groupsOf = (providers: ReadonlyArray<Provider>): ReadonlyArray<string> => [
  ...new Set(providers.flatMap(({ group }) => group ? [group] : []))
]

export const statusPageOf = ({ kind, statusUrl }: Provider): StatusPage => ({ kind, statusUrl })

// The invalidation tag of every query that reads the provider list. A
// Command that changes the list invalidates it, and those queries refetch.
export const ProvidersTag = Query.Tag("providers")

// A web address we can fetch: http or https, with a dotted host. Status
// pages and probe targets are both checked with it.
export const WebUrl = Schema.Trimmed.check(
  Schema.makeFilter<string>((value) => {
    const url = URL.parse(value)
    return url !== null && (url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".")
      ? true
      : "Use a full address, like https://status.example.com"
  })
)

// What the add and edit form produces. The store gives it an id.
export const ProviderDraft = Schema.Struct({
  name: Schema.Trimmed.check(Schema.isNonEmpty(), Schema.isMaxLength(60)),
  group: Schema.optionalKey(Schema.Trimmed.check(Schema.isNonEmpty(), Schema.isMaxLength(40))),
  statusUrl: WebUrl,
  probeUrl: Schema.optionalKey(WebUrl)
})
export type ProviderDraft = typeof ProviderDraft.Type

// An id that reads like the name and isn't taken: "Fly.io" is "fly-io", and a
// second "GitHub" is "github-2". Ids appear in URLs, so they stay readable.
export const newProviderId = (name: string, taken: ReadonlyArray<string>): string => {
  const base = name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") ||
    "provider"
  let id = base
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`
  return id
}

// Reading or writing the saved list failed: storage full or blocked, or
// what's saved no longer decodes.
export class ProviderStoreError extends Schema.TaggedError<ProviderStoreError>()("ProviderStoreError", {
  message: Schema.String
}) {}

// Why a status page couldn't be added: no platform hearsay reads answered
// at that address, the page answers but a browser may not read it (it
// redirects elsewhere without CORS headers, as status.instatus.com does),
// or the address couldn't be reached to find out.
export class UnreadableStatusPage extends Schema.TaggedError<UnreadableStatusPage>()("UnreadableStatusPage", {
  url: Schema.String
}) {}

export class UnreachableStatusPage extends Schema.TaggedError<UnreachableStatusPage>()("UnreachableStatusPage", {
  url: Schema.String
}) {}

export class BlockedStatusPage extends Schema.TaggedError<BlockedStatusPage>()("BlockedStatusPage", {
  url: Schema.String
}) {}
