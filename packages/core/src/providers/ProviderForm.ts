import {
  type BlockedStatusPage,
  kindNames,
  newProviderId,
  type Provider,
  ProviderDraft,
  type UnreachableStatusPage,
  type UnreadableStatusPage,
  WebUrl
} from "#domain/Provider"
import { Effect, Match, Option, Schema } from "effect"
import { Validation } from "effect/ui"
import { ProviderStore } from "./services/ProviderStore.ts"
import { StatusSource } from "../status/services/StatusSource.ts"

// The add and edit form, shared by every host: its rules, its labels, and
// what saving a draft does. Each host draws the fields its own way.

const isWebUrl = Schema.is(WebUrl)

// The form's rules, for showing errors while typing. `ProviderDraft` is
// still what decides at submit: these only say why a field doesn't decode.
// Values are kept as typed and trimmed when checked.
export const ProviderForm = Validation.make({
  name: { required: "Give it a name", rules: [[(name) => name.trim().length <= 60, "At most 60 characters"]] },
  group: { required: "Pick a group", rules: [[(group) => group.trim().length <= 40, "At most 40 characters"]] },
  statusUrl: {
    required: "Add its status page address",
    rules: [[(url) => isWebUrl(url.trim()), "Use a full address, like https://status.example.com"]]
  },
  // Optional: without it the row shows "No probe".
  probeUrl: {
    rules: [[(url) => isWebUrl(url.trim()), "Use a full address, like https://api.example.com"]]
  }
}, { mode: "onBlur" })

export const FieldName = Schema.Literals(["name", "group", "statusUrl", "probeUrl"])
export type FieldName = typeof FieldName.Type

// The form's values decoded at the boundary. An empty probe address means
// none, so the key is left out rather than set to "".
export const toDraft = (values: Record<FieldName, string>): Option.Option<ProviderDraft> => {
  const probeUrl = values.probeUrl.trim()
  const required = { name: values.name.trim(), group: values.group.trim(), statusUrl: values.statusUrl.trim() }
  return Schema.decodeUnknownOption(ProviderDraft)(probeUrl === "" ? required : { ...required, probeUrl })
}

// The submitted form as a draft, or none while a field is wrong.
export const draftOf = (form: typeof ProviderForm.State.Type) =>
  Option.flatMap(ProviderForm.validate(form).value, toDraft)

// What the form starts from: the saved provider, or blanks in `group`.
export const valuesOf = (provider: Provider | null, group: string) => ({
  name: provider?.name ?? "",
  group: provider?.group ?? group,
  statusUrl: provider?.statusUrl ?? "",
  probeUrl: provider?.probeUrl ?? ""
}) satisfies Record<FieldName, string>

const platforms = `${kindNames.statuspage} (incident.io and OpenStatus too), ${kindNames.betterstack}, ` +
  `${kindNames.instatus}, ${kindNames.cachet} and ${kindNames.statuspal}`

export const fieldLabels = {
  name: { label: "Name", hint: null, placeholder: "GitHub" },
  group: { label: "Group", hint: null, placeholder: "work" },
  statusUrl: {
    label: "Status page",
    hint: `Its platform is detected: ${platforms}.`,
    placeholder: "https://www.githubstatus.com"
  },
  probeUrl: {
    label: "Probe address (optional)",
    hint: "Something of theirs we can reach ourselves, such as their API.",
    placeholder: "https://api.github.com"
  }
} satisfies Record<FieldName, { readonly label: string; readonly hint: string | null; readonly placeholder: string }>

// Adds a provider, or replaces the one with `id`. A new provider's id is
// made from its name here, against the ids already stored. The status page
// is read first to learn its platform, so a page hearsay can't read is
// refused rather than saved to fail on every poll. An edit that keeps the
// address keeps its platform without asking again. Each host's save Command
// builds its body from this and answers with its own messages.
export const makeSaveDraft = Effect.gen(function*() {
  const store = yield* ProviderStore
  const source = yield* StatusSource
  return Effect.fn("saveDraft")(function*(id: string | null, draft: ProviderDraft) {
    const stored = yield* store.list
    const existing = stored.find((provider) => provider.id === id)
    const kind = existing?.statusUrl === draft.statusUrl ? existing.kind : yield* source.detect(draft.statusUrl)
    const taken = stored.map((provider) => provider.id)
    const provider: Provider = { ...draft, id: id ?? newProviderId(draft.name, taken), kind }
    yield* store.save(provider)
    return provider
  })
})

// Why the status page field was refused, shown under it. The field's hint
// already names the platforms hearsay reads.
export const statusUrlProblem = (error: UnreadableStatusPage | BlockedStatusPage | UnreachableStatusPage): string =>
  Match.valueTags(error, {
    UnreadableStatusPage: () => "hearsay can't read this page: it isn't on any of those platforms.",
    BlockedStatusPage: () =>
      "This page answers, but won't let hearsay read it. If it moves you to another address, add that one.",
    UnreachableStatusPage: () => "Couldn't reach this page to check it. Try again once you're online."
  })

const repository = "https://github.com/jotapemattos/hearsay"

// A new issue asking hearsay to read pages like this one, from the repo's
// platform-request template with the page's address filled in. The person
// still reads it and submits it on GitHub: nothing is sent from here.
export const platformRequestUrl = (statusUrl: string): string => {
  const host = URL.canParse(statusUrl) ? new URL(statusUrl).host : statusUrl
  const params = { template: "platform-request.yml", title: `Read status pages like ${host}`, url: statusUrl }
  const query = Object.entries(params).map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("&")
  return `${repository}/issues/new?${query}`
}

// The request offered next to the refusal, for a page on no platform hearsay
// reads. A blocked page may be one too: a browser can't tell a page that
// moves elsewhere from one on a platform that just doesn't let it read, so
// it's offered after the advice to add where it moves to. An unreachable
// page is fixed by being online.
export const platformRequest = (error: UnreadableStatusPage | BlockedStatusPage | UnreachableStatusPage): string | null =>
  error._tag === "UnreachableStatusPage" ? null : platformRequestUrl(error.url)
