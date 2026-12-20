import { Provider, ProviderDraft, ProvidersTag } from "@hearsay/core/domain/Provider"
import {
  draftOf,
  FieldName,
  fieldLabels,
  ProviderForm,
  makeSaveDraft,
  platformRequest,
  statusUrlProblem,
  valuesOf
} from "@hearsay/core/providers/ProviderForm"
import { Effect, Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { PlusIcon } from "./Logo.ts"
import { Button, Dialog, DialogDismissReason, Field, Form, Input } from "effect/ui/kit"

export const ProviderDialogMessage = UiSchema.TaggedEnum({
  RequestedOpenProviderDialog: {},
  RequestedCloseProviderDialog: { reason: DialogDismissReason },
  ChangedProviderField: { name: FieldName, value: Schema.String },
  LeftProviderField: { name: FieldName },
  SubmittedProviderForm: {},
  SucceededSaveProvider: { provider: Provider },
  FailedSaveProvider: { message: Schema.String },
  // The status page isn't one hearsay can read: shown on its field, with
  // a link to request its platform when it may be on one hearsay doesn't know.
  RejectedStatusUrl: { message: Schema.String, request: Schema.NullOr(Schema.String) }
})

export const ProviderDialogEvents = UiSchema.TaggedEnum({
  Saved: { provider: Provider }
})

// Saves the dialog's draft, answered with the dialog's own messages. Only
// the dialog issues it. What saving does is shared: see `makeSaveDraft`.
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
      const saveDraft = yield* makeSaveDraft
      return ({ draft, id }) =>
        saveDraft(id, draft).pipe(
          Effect.match({
            onSuccess: (provider) => ProviderDialogMessage.SucceededSaveProvider({ provider }),
            onFailure: (error) =>
              error._tag === "ProviderStoreError"
                ? ProviderDialogMessage.FailedSaveProvider({ message: error.message })
                : ProviderDialogMessage.RejectedStatusUrl({ message: statusUrlProblem(error), request: platformRequest(error) })
          })
        )
    })
  )
}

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
    problem: Schema.NullOr(Schema.String),
    // The issue link offered under a refused status page, until it changes.
    request: Schema.NullOr(Schema.String)
  }),
  message: ProviderDialogMessage,
  events: ProviderDialogEvents
}).make({
  init: ($) => ({
    open: false,
    form: ProviderForm.init(valuesOf($.props.provider, $.props.groups[0] ?? "")),
    problem: null,
    request: null
  }),
  update: {
    // Every opening starts from the saved provider, not a stale draft.
    RequestedOpenProviderDialog: ($) =>
      $.evolve({
        open: true,
        form: ProviderForm.init(valuesOf($.props.provider, $.props.groups[0] ?? "")),
        problem: null,
        request: null
      }),
    // A stray press outside doesn't throw away what was typed; Escape and
    // Cancel still close.
    RequestedCloseProviderDialog: ($, { reason }) =>
      reason === "outside-press" && $.model.form.edited.length > 0 ? $.model : $.evolve({ open: false }),
    ChangedProviderField: ($, { name, value }) =>
      $.evolve({ form: ProviderForm.change(name, value), request: name === "statusUrl" ? null : $.model.request }),
    LeftProviderField: ($, { name }) => $.evolve({ form: ProviderForm.blur(name) }),
    SubmittedProviderForm: ($) => {
      const form = ProviderForm.submit($.model.form)
      return Option.match(draftOf(form), {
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
    RejectedStatusUrl: ($, { message, request }) =>
      $.evolve({ form: ProviderForm.reject($.model.form, { statusUrl: [message] }), request })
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
            result._tag === "Invalid" && part.error(h.p.class("field__error"))?.children(result.errors[0]),
            name === "statusUrl" && model.request !== null && h.p.class("field__hint field__request").children(
              "Not on the list? ",
              h.a.attrs({ href: model.request, target: "_blank", rel: "noopener noreferrer" }).children(
                "Request this platform ↗"
              )
            )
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
            editing ? "Edit" : [PlusIcon(h), "Add provider"]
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
