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
import type { FetchError } from "#domain/FetchError"
import { Cause, Effect, Match, Option, Schema, type Types } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Validation } from "effect/ui"
import { ProviderStore } from "./services/ProviderStore.ts"
import { count } from "../format.ts"
import { ProbeAnswer } from "../probes/services/Prober.ts"
import { type InspectedPage, StatusSource } from "../status/services/StatusSource.ts"

// The add and edit form, shared by every host: its rules, its labels, and
// what saving a draft does. Each host draws the fields its own way.

const isWebUrl = Schema.is(WebUrl)

// The form's rules, for showing errors while typing. `ProviderDraft` is
// still what decides at submit: these only say why a field doesn't decode.
// Values are kept as typed and trimmed when checked.
export const ProviderForm = Validation.make({
  name: { required: "Give it a name", rules: [[(name) => name.trim().length <= 60, "At most 60 characters"]] },
  // Optional: without one the provider is filed under no group.
  group: { rules: [[(group) => group.trim().length <= 40, "At most 40 characters"]] },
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

// The form's values decoded at the boundary. An empty group or probe address
// means none, so the key is left out rather than set to "".
export const toDraft = (values: Record<FieldName, string>): Option.Option<ProviderDraft> => {
  const group = values.group.trim()
  const probeUrl = values.probeUrl.trim()
  const draft: Types.Mutable<typeof ProviderDraft.Encoded> = { name: values.name.trim(), statusUrl: values.statusUrl.trim() }
  if (group !== "") draft.group = group
  if (probeUrl !== "") draft.probeUrl = probeUrl
  return Schema.decodeUnknownOption(ProviderDraft)(draft)
}

// The submitted form as a draft, or none while a field is wrong.
export const draftOf = (form: typeof ProviderForm.State.Type) =>
  Option.flatMap(ProviderForm.validate(form).value, toDraft)

// What the form starts from: the saved provider, or blanks, a new one in `group`.
export const valuesOf = (provider: Provider | null, group: string) => ({
  name: provider?.name ?? "",
  group: provider === null ? group : provider.group ?? "",
  statusUrl: provider?.statusUrl ?? "",
  probeUrl: provider?.probeUrl ?? ""
}) satisfies Record<FieldName, string>

// Where the status pages hearsay reads are hosted, by the names people know
// them by: incident.io and OpenStatus pages answer as Statuspage does.
const platforms = [
  kindNames.statuspage,
  "incident.io",
  "OpenStatus",
  kindNames.betterstack,
  kindNames.instatus,
  kindNames.cachet,
  kindNames.statuspal
]
const everyPlatform = new Intl.ListFormat("en", { type: "conjunction" }).format(platforms)
const anyPlatform = new Intl.ListFormat("en", { type: "disjunction" }).format(platforms)

export const fieldLabels = {
  name: { label: "Name", hint: null, placeholder: "GitHub", optional: false },
  group: { label: "Group", hint: null, placeholder: "work", optional: true },
  statusUrl: {
    label: "Status page",
    hint: `Works with status pages hosted on ${everyPlatform}.`,
    placeholder: "https://www.githubstatus.com",
    optional: false
  },
  probeUrl: {
    label: "Probe URL",
    hint: "Something of theirs we can reach ourselves, such as their API.",
    placeholder: "https://api.github.com/rate_limit",
    optional: true
  }
} satisfies Record<
  FieldName,
  { readonly label: string; readonly hint: string | null; readonly placeholder: string; readonly optional: boolean }
>

// What checking a status page found, before saving: "Decoded · 9
// components". What it says now comes from its description.
export const decodedLabel = (inspected: InspectedPage): string =>
  inspected.status.components.length === 0
    ? "Decoded"
    : `Decoded · ${count(inspected.status.components.length, "component")}`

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

// What checking the status page says about its field, for `validate`: no
// errors once it's read, its refusal otherwise. Loading leaves the field
// `Validating`.
export const statusUrlChecks = (
  result: AsyncResult.AsyncResult<InspectedPage, UnreadableStatusPage | BlockedStatusPage | UnreachableStatusPage>
): AsyncResult.AsyncResult<ReadonlyArray<string>> =>
  AsyncResult.match(result, {
    onInitial: ({ waiting }) => AsyncResult.initial(waiting),
    onSuccess: ({ waiting }) => AsyncResult.success([], { waiting }),
    onFailure: ({ cause, waiting }) =>
      AsyncResult.success(
        Cause.findErrorOption(cause).pipe(
          Option.match({ onNone: () => ["Couldn't check this page."], onSome: (error) => [statusUrlProblem(error)] })
        ),
        { waiting }
      )
  })

// Why the status page field was refused, shown under it in place of the
// hint, so each reason says what to do on its own.
export const statusUrlProblem = (error: UnreadableStatusPage | BlockedStatusPage | UnreachableStatusPage): string =>
  Match.valueTags(error, {
    UnreadableStatusPage: () => `hearsay can't read this page. It only reads status pages hosted on ${anyPlatform}.`,
    BlockedStatusPage: () =>
      "This page answers, but won't let hearsay read it. If it moves you to another address, add that one.",
    UnreachableStatusPage: () => "Couldn't reach this page to check it. Try again once you're online."
  })

// The probe address to try before saving: one that passes its own rules,
// other than none at all or an edit's saved one, whose probes already show
// how it answers.
export const probeToCheck = (provider: Provider | null, form: typeof ProviderForm.State.Type) => {
  const probeUrl = form.values.probeUrl.trim()
  return probeUrl !== "" && probeUrl !== provider?.probeUrl && ProviderForm.passes(form, "probeUrl")
    ? { probeUrl }
    : undefined
}

// What trying a probe address found. It's advice and never one of the
// field's errors, so it can't hold back a save: a service may be down now
// and still be the right one to watch.
export type ProbeCheck = {
  readonly tone: "pending" | "up" | "hidden" | "trouble"
  readonly message: string
}

// `from` is where the probes run. Only a browser is refused by a service
// that blocks other sites, or by an extension that blocks the request, and it
// can't tell either from one that's down.
export const probeCheck = (
  result: AsyncResult.AsyncResult<ProbeAnswer, FetchError>,
  from: "browser" | "terminal"
): ProbeCheck =>
  AsyncResult.match(result, {
    onInitial: () => ({ tone: "pending", message: "Trying the address…" }),
    onSuccess: ({ value }) =>
      ProbeAnswer.match(value, {
        Read: ({ status }): ProbeCheck => ({ tone: "up", message: `Readable. Answers ${status}, which counts as up.` }),
        Hidden: (): ProbeCheck => ({
          tone: "hidden",
          message: "Answers, but a browser can't read its status. It will show as reachable."
        })
      }),
    onFailure: ({ cause }) => ({
      tone: "trouble",
      message: Option.match(Cause.findErrorOption(cause), {
        onNone: () => "Couldn't try this address.",
        onSome: (error) => probeProblem(error, from)
      })
    })
  })

const probeProblem = (error: FetchError, from: "browser" | "terminal"): string => {
  const unreachable = from === "browser"
    ? "Couldn't reach it from this browser. It may be down, block other sites, or be blocked by a browser extension."
    : "Couldn't reach it from this terminal. It may be down."
  return Match.valueTags(error, {
    HttpError: ({ status }) => `Readable. Answers ${status}, which counts as down.`,
    Timeout: ({ afterMillis }) => `No answer after ${afterMillis / 1000}s, which counts as down.`,
    NetworkError: () => unreachable,
    DecodeError: () => unreachable
  })
}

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

// The request offered when checking a page before saving refused it.
export const checkedPlatformRequest = (
  result: AsyncResult.AsyncResult<InspectedPage, UnreadableStatusPage | BlockedStatusPage | UnreachableStatusPage>
): string | null =>
  AsyncResult.isFailure(result)
    ? Option.getOrNull(Option.map(Cause.findErrorOption(result.cause), platformRequest))
    : null
