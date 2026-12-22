import { Effect, Option, Result, Schema, SchemaGetter, SchemaTransformation } from "effect"
import { Provider, WebUrl } from "./Provider.ts"

// The provider list as it's saved and as it's exported: one JSON document,
// the same in `localStorage`, in the terminal's config file and in a
// downloaded file. `format` says it's a hearsay list, and `version` says
// which shape it has, so a later shape can still read this one.
export const providerListFormat = "hearsay/providers"

// An id as \`newProviderId\` makes them: lowercase words joined by dashes.
// Ids are a path segment of the provider's page, and the router refuses to
// print some segments, such as "." and "..".
const ProviderId = Schema.String.check(
  Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { expected: "an id of lowercase letters, digits and dashes" })
)

// Probe addresses hearsay used to ship, and what replaced them. A browser
// couldn't read the old ones, probing GitHub's used up the hourly quota, and
// ad blockers refuse Cloudflare's `/cdn-cgi/trace`, which looks like an outage.
const retiredProbeUrls: ReadonlyMap<string, string> = new Map([
  ["https://api.github.com", "https://api.github.com/rate_limit"],
  ["https://registry.npmjs.org/-/ping", "https://registry.npmjs.org/ini/latest"],
  ["https://api.vercel.com", "https://api.vercel.com/v2/user"],
  ["https://api.cloudflare.com/client/v4", "https://speed.cloudflare.com/__down?bytes=0"],
  ["https://www.cloudflare.com/cdn-cgi/trace", "https://speed.cloudflare.com/__down?bytes=0"],
  ["https://api.openai.com/v1", "https://api.openai.com/v1/models"],
  ["https://api.anthropic.com", "https://api.anthropic.com/v1/models"]
])

// A probe address that moves off a retired default as it's read. Only an
// exact match does: any other address is the user's own.
const SavedProbeUrl = WebUrl.pipe(Schema.decodeTo(
  WebUrl,
  SchemaTransformation.transform({ decode: (url) => retiredProbeUrls.get(url) ?? url, encode: (url) => url })
))

// A saved or imported provider. Stricter than `Provider` on what reaches
// the page: ids appear in URLs and status pages become links, so a file
// can't bring an id the router can't print or a `javascript:` address.
const SavedProvider = Schema.Struct({
  ...Provider.fields,
  id: ProviderId,
  statusUrl: WebUrl,
  probeUrl: Schema.optionalKey(SavedProbeUrl)
})

// Ids pick a provider's page and its row, so two with one id would show as
// one.
const SavedProviders = Schema.Array(SavedProvider).check(
  Schema.makeFilter((providers) => {
    const ids = providers.map(({ id }) => id)
    const repeated = ids.find((id, index) => ids.indexOf(id) !== index)
    return repeated === undefined ? true : `Two providers share the id "${repeated}"`
  })
)

export const ProviderListV1 = Schema.Struct({
  format: Schema.Literal(providerListFormat),
  version: Schema.Literal(1),
  providers: SavedProviders
})
export type ProviderList = typeof ProviderListV1.Type

// Before versions, the list was saved as a bare array. It decodes into the
// current shape; the next save writes it as one.
const ProviderListV0 = SavedProviders.pipe(Schema.decodeTo(ProviderListV1, {
  decode: SchemaGetter.transform((providers) => ({ format: providerListFormat, version: 1 as const, providers })),
  encode: SchemaGetter.transform(({ providers }) => providers)
}))

// Every shape hearsay has saved, decoded into the current one. Encoding
// always writes the current shape.
export const ProviderListJson = Schema.fromJsonString(Schema.Union([ProviderListV1, ProviderListV0]))
const CurrentJson = Schema.fromJsonString(ProviderListV1, { space: 2 })

// What a document that isn't a list hearsay can read was instead.
export const UnreadableReason = Schema.Literals(["not-json", "not-a-provider-list", "newer-version", "invalid"])
export type UnreadableReason = typeof UnreadableReason.Type

export class UnreadableProviderList extends Schema.TaggedError<UnreadableProviderList>()("UnreadableProviderList", {
  reason: UnreadableReason,
  // The first thing that's wrong, for an invalid list.
  detail: Schema.String
}) {
  override get message() {
    switch (this.reason) {
      case "not-json":
        return "It isn't JSON."
      case "not-a-provider-list":
        return "It isn't a hearsay provider list."
      case "newer-version":
        return "It was saved by a newer version of hearsay."
      case "invalid":
        return `One of its providers isn't valid: ${this.detail}`
    }
  }
}

// Just enough of a document to tell a hearsay list from anything else, and
// which version made it.
const Envelope = Schema.Struct({ format: Schema.Literal(providerListFormat), version: Schema.Number })
const isEnvelope = Schema.is(Envelope)
const isArray = Schema.is(Schema.Array(Schema.Unknown))
const Json = Schema.fromJsonString(Schema.Unknown)

// The first problem of a document against the one shape it claims, with
// where it is: "Expected ... at ["providers"][2]["statusUrl"]".
const firstProblem = (schema: typeof ProviderListV1 | typeof SavedProviders, text: string) =>
  Schema.decodeUnknownResult(Schema.fromJsonString(schema))(text).pipe(
    Result.match({ onSuccess: () => "", onFailure: (error) => error.message.replace(/\s*\n\s*/g, " ") })
  )

// Why a document didn't decode, read from the document rather than from
// the union's error, which only says it matched neither shape.
const unreadable = (text: string): UnreadableProviderList =>
  Option.match(Schema.decodeUnknownOption(Json)(text), {
    onNone: () => new UnreadableProviderList({ reason: "not-json", detail: "" }),
    onSome: (json) =>
      isEnvelope(json)
        ? json.version > 1
          ? new UnreadableProviderList({ reason: "newer-version", detail: `version ${json.version}` })
          : new UnreadableProviderList({ reason: "invalid", detail: firstProblem(ProviderListV1, text) })
        : isArray(json)
        ? new UnreadableProviderList({ reason: "invalid", detail: firstProblem(SavedProviders, text) })
        : new UnreadableProviderList({ reason: "not-a-provider-list", detail: "" })
  })

export const decodeProviderList = (text: string): Effect.Effect<ReadonlyArray<Provider>, UnreadableProviderList> =>
  Schema.decodeUnknownEffect(ProviderListJson)(text).pipe(
    Effect.map(({ providers }) => providers),
    Effect.mapError(() => unreadable(text))
  )

// The list as the current version's JSON. A list the store holds always
// encodes; one with a repeated id or a bad address fails.
export const encodeProviderList = (providers: ReadonlyArray<Provider>): Effect.Effect<string, Schema.SchemaError> =>
  Schema.encodeEffect(CurrentJson)({ format: providerListFormat, version: 1, providers })
