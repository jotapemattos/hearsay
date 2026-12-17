import { kindNames, newProviderId, Provider, ProviderDraft, ProvidersTag, WebUrl } from "@hearsay/core/domain/Provider"
import { StatusSource } from "@hearsay/core/status/services/StatusSource"
import { Effect, Match, Option, Schema } from "effect"
import { Command, UiSchema, Validation } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button, Dialog, DialogDismissReason, Field, Form, Input } from "effect/ui/kit"
import { ProviderStore } from "@hearsay/core/providers/services/ProviderStore"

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

const FieldName = Schema.Literals(["name", "group", "statusUrl", "probeUrl"])
type FieldName = typeof FieldName.Type

// The form's values decoded at the boundary. An empty probe address means
// none, so the key is left out rather than set to "".
const toDraft = (values: Record<FieldName, string>): Option.Option<ProviderDraft> => {
  const probeUrl = values.probeUrl.trim()
  const required = { name: values.name.trim(), group: values.group.trim(), statusUrl: values.statusUrl.trim() }
  return Schema.decodeUnknownOption(ProviderDraft)(probeUrl === "" ? required : { ...required, probeUrl })
}

const valuesOf = (provider: Provider | null, group: string) => ({
  name: provider?.name ?? "",
  group: provider?.group ?? group,
  statusUrl: provider?.statusUrl ?? "",
  probeUrl: provider?.probeUrl ?? ""
})

export const ProviderDialogMessage = UiSchema.TaggedEnum({
  RequestedOpenProviderDialog: {},
  RequestedCloseProviderDialog: { reason: DialogDismissReason },
  ChangedProviderField: { name: FieldName, value: Schema.String },
  LeftProviderField: { name: FieldName },
  SubmittedProviderForm: {},
  SucceededSaveProvider: { provider: Provider },
  FailedSaveProvider: { message: Schema.String },
  // The status page isn't one hearsay can read: shown on its field.
  RejectedStatusUrl: { message: Schema.String }
})

export const ProviderDialogEvents = UiSchema.TaggedEnum({
  Saved: { provider: Provider }
})

const platforms = `${kindNames.statuspage} (incident.io too), ${kindNames.betterstack}, ${kindNames.instatus} and ${kindNames.cachet}`

// Adds a provider, or replaces the one with `id`. A new provider's id is
// made from its name here, against the ids already stored. The status page
// is read first to learn its platform, so a page hearsay can't read is
// refused rather than saved to fail on every poll. An edit that keeps the
// address keeps its platform without asking again. Only the dialog issues
// it, so the body answers with the dialog's own messages.
export class SaveProvider extends Command.Service<SaveProvider>()(
  "providers/SaveProvider",
  {
    args: { id: Schema.NullOr(Schema.String), draft: ProviderDraft },
    success: ProviderDialogMessage,
    invalidates: () => [ProvidersTag]
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const store = yield* ProviderStore
      const source = yield* StatusSource
      return ({ draft, id }) =>
        Effect.gen(function*() {
          const stored = yield* store.list
          const existing = stored.find((provider) => provider.id === id)
          const kind = existing?.statusUrl === draft.statusUrl ? existing.kind : yield* source.detect(draft.statusUrl)
          const taken = stored.map((provider) => provider.id)
          const provider: Provider = { ...draft, id: id ?? newProviderId(draft.name, taken), kind }
          yield* store.save(provider)
          return provider
        }).pipe(
          Effect.match({
            onSuccess: (provider) => ProviderDialogMessage.SucceededSaveProvider({ provider }),
            onFailure: Match.valueTags({
              UnreadableStatusPage: () =>
                // The field's hint already names the platforms it reads.
                ProviderDialogMessage.RejectedStatusUrl({ message: "hearsay can't read this page: it isn't on any of those platforms." }),
              BlockedStatusPage: () =>
                ProviderDialogMessage.RejectedStatusUrl({
                  message: "This page answers, but won't let a browser read it. If it moves you to another address, add that one."
                }),
              UnreachableStatusPage: () =>
                ProviderDialogMessage.RejectedStatusUrl({ message: "Couldn't reach this page to check it. Try again once you're online." }),
              ProviderStoreError: ({ message }) => ProviderDialogMessage.FailedSaveProvider({ message })
            })
          })
        )
    })
  )
}

const fieldLabels = {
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

// The add and edit dialog, with its own trigger. `provider` null adds one.
// The dialog owns the draft while it's open: the parent only hears `Saved`.
export const ProviderDialog = Html.component({
  name: "ProviderDialog",
  props: Schema.Struct({
    provider: Schema.NullOr(Provider),
    // Groups already in use, offered as suggestions.
    groups: Schema.Array(Schema.String)
  }),
  model: Schema.Struct({
    open: Schema.Boolean,
    form: ProviderForm.State,
    problem: Schema.NullOr(Schema.String)
  }),
  message: ProviderDialogMessage,
  events: ProviderDialogEvents
}).make({
  init: ($) => ({
    open: false,
    form: ProviderForm.init(valuesOf($.props.provider, $.props.groups[0] ?? "")),
    problem: null
  }),
  update: {
    // Every opening starts from the saved provider, not a stale draft.
    RequestedOpenProviderDialog: ($) =>
      $.evolve({
        open: true,
        form: ProviderForm.init(valuesOf($.props.provider, $.props.groups[0] ?? "")),
        problem: null
      }),
    // A stray press outside doesn't throw away what was typed; Escape and
    // Cancel still close.
    RequestedCloseProviderDialog: ($, { reason }) =>
      reason === "outside-press" && $.model.form.edited.length > 0 ? $.model : $.evolve({ open: false }),
    ChangedProviderField: ($, { name, value }) => $.evolve({ form: ProviderForm.change(name, value) }),
    LeftProviderField: ($, { name }) => $.evolve({ form: ProviderForm.blur(name) }),
    SubmittedProviderForm: ($) => {
      const form = ProviderForm.submit($.model.form)
      const draft = Option.flatMap(ProviderForm.validate(form).value, toDraft)
      return Option.match(draft, {
        // Every field now shows its error, and `Form` focuses the first one.
        onNone: () => $.evolve({ form }),
        onSome: (draft) =>
          $.evolve({ form, problem: null }).run(SaveProvider.make({ id: $.props.provider?.id ?? null, draft }))
      })
    },
    SucceededSaveProvider: ($, { provider }) =>
      $.evolve({ open: false }).emit(ProviderDialogEvents.Saved({ provider })),
    FailedSaveProvider: ($, { message }) => $.evolve({ problem: message }),
    // `reject` shows the error on the field until its value changes.
    RejectedStatusUrl: ($, { message }) => $.evolve({ form: ProviderForm.reject($.model.form, { statusUrl: [message] }) })
  },
  view: (h, model) => {
    const { fields } = ProviderForm.validate(model.form)
    const saving = h.isRunning(SaveProvider)
    const editing = h.props.provider !== null

    const field = (name: FieldName) => {
      const { hint, label, placeholder } = fieldLabels[name]
      const result = fields[name]
      return Field(h, {
        key: name,
        props: { invalid: result._tag === "Invalid", described: hint !== null },
        view: (part) =>
          part.root(h.div.class("field")).children(
            part.label(h.label).children(label),
            Input(h, {
              element: part.control(h.input),
              props: { value: result.value, disabled: saving },
              onUpdate: ({ value }) => ProviderDialogMessage.ChangedProviderField({ name, value })
            }).attrs({
              name,
              placeholder,
              autocomplete: "off",
              list: name === "group" ? h.id("groups") : undefined,
              type: name === "statusUrl" || name === "probeUrl" ? "url" : "text"
            }).on("blur", ProviderDialogMessage.LeftProviderField({ name })),
            hint !== null && part.description(h.p.class("field__hint"))?.children(hint),
            result._tag === "Invalid" && part.error(h.p.class("field__error"))?.children(result.errors[0])
          )
      })
    }

    return Dialog(h, {
      props: { open: model.open },
      onEmit: {
        RequestedOpen: () => ProviderDialogMessage.RequestedOpenProviderDialog(),
        RequestedClose: ({ reason }) => ProviderDialogMessage.RequestedCloseProviderDialog({ reason }),
        Settled: () => undefined
      },
      view: (dialog) =>
        h.div.class("dialog-anchor").children(
          dialog.trigger(h.button.class(editing ? "button button--quiet" : "button")).children(
            editing ? "Edit" : "Add provider"
          ),
          dialog.portal(h.div)?.children(
            dialog.backdrop(h.div.class("backdrop")),
            dialog.viewport(h.div.class("viewport")).children(
              dialog.popup(h.div.class("popup")).children(
                dialog.title(h.h2).children(editing ? `Edit ${h.props.provider?.name ?? ""}` : "Add a provider"),
                Form(h, {
                  onEmit: { Submitted: () => ProviderDialogMessage.SubmittedProviderForm() },
                  view: (form) =>
                    // `novalidate`: these rules are the only ones, the same
                    // in tests as in the browser.
                    form.root(h.form.attr("novalidate", "")).children(
                      field("name"),
                      field("group"),
                      h.datalist.attr("id", h.id("groups")).children(
                        h.props.groups.map((group) => h.option.key(group).attr("value", group))
                      ),
                      field("statusUrl"),
                      field("probeUrl"),
                      model.problem !== null && h.p.class("form__problem").attr("role", "alert").children(model.problem),
                      h.div.class("form__actions").children(
                        Button(h, { element: dialog.close(h.button.class("button button--quiet")) }).children("Cancel"),
                        Button(h, { props: { type: "submit", disabled: saving } }).class("button").children(
                          saving ? "Saving…" : editing ? "Save" : "Add"
                        )
                      )
                    )
                })
              )
            )
          )
        )
    })
  }
})
