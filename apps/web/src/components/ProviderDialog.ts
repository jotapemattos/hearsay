import { kindNames, Provider, ProviderDraft, ProvidersTag } from "@hearsay/core/domain/Provider"
import { CheckProbeAddress } from "@hearsay/core/queries/CheckProbeAddress"
import { InspectStatusPage } from "@hearsay/core/queries/InspectStatusPage"
import {
  decodedLabel,
  draftOf,
  FieldName,
  fieldLabels,
  checkedPlatformRequest,
  ProviderForm,
  makeSaveDraft,
  platformRequest,
  probeCheck,
  probeToCheck,
  statusUrlChecks,
  statusUrlProblem,
  valuesOf
} from "@hearsay/core/providers/ProviderForm"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { count, host } from "@hearsay/core/format"
import { ProviderStore } from "@hearsay/core/providers/services/ProviderStore"
import { Command, UiSchema, type View } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { TickIcon } from "./ExportDialog.ts"
import { PlusIcon } from "./Logo.ts"
import { Button, Checkbox, Dialog, DialogDismissReason, Field, Form, Input } from "effect/ui/kit"
import { starterProviders } from "./starters.ts"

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
  RejectedStatusUrl: { message: Schema.String, request: Schema.NullOr(Schema.String) },
  ToggledStarter: { id: Schema.String, picked: Schema.Boolean },
  ClickedAddStarters: {},
  NamedStarterGroup: { value: Schema.String },
  // One of the groups in use, none (""), or null to name a new one.
  PickedGroup: { group: Schema.NullOr(Schema.String) },
  SucceededAddStarters: {},
  ClickedAddOwn: {},
  FocusedNameField: {}
})

// Saves the picked starter providers, under `group` if one was named. A failure is shown like a failed save.
export class AddStarterProviders extends Command.Service<AddStarterProviders>()(
  "providers/AddStarterProviders",
  {
    args: { ids: Schema.Array(Schema.String), group: Schema.String },
    success: ProviderDialogMessage,
    invalidates: () => [ProvidersTag]
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const store = yield* ProviderStore
      return ({ group, ids }) =>
        Effect.forEach(
          starterProviders.filter(({ id }) => ids.includes(id)),
          (provider) => store.save(group.trim() === "" ? provider : { ...provider, group: group.trim() }),
          { discard: true }
        ).pipe(
          Effect.match({
            onSuccess: () => ProviderDialogMessage.SucceededAddStarters(),
            onFailure: (error) => ProviderDialogMessage.FailedSaveProvider({ message: error.message })
          })
        )
    })
  )
}

const NameField = Html.ref("ProviderDialog.name", "input")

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

// The status page to check before saving: an address that passes its own
// rules, other than an edit's saved one, which is known to work.
const pageToCheck = (provider: Provider | null, form: typeof ProviderForm.State.Type) => {
  const statusUrl = form.values.statusUrl.trim()
  return ProviderForm.passes(form, "statusUrl") && statusUrl !== provider?.statusUrl ? { statusUrl } : undefined
}

// The add and edit dialog, with its own trigger. `provider` null adds one.
// The dialog owns the draft while it's open: the parent only hears `Saved`.
export const ProviderDialog = Html.component({
  name: "ProviderDialog",
  props: Schema.Struct({
    provider: Schema.NullOr(Provider),
    // Groups already in use, offered as suggestions.
    groups: Schema.Array(Schema.String),
    // Nothing is on the list yet, so adding starts from the starters.
    emptyList: Schema.optionalKey(Schema.Boolean)
  }),
  model: Schema.Struct({
    open: Schema.Boolean,
    // An empty list is offered the starters before the form.
    step: Schema.Literals(["starters", "form"]),
    // The ids of the picked starters.
    picked: Schema.Array(Schema.String),
    // The group the starters go in, or "" for none.
    starterGroup: Schema.String,
    // "New…" is picked in the form, so the new group's name is asked for.
    namingGroup: Schema.Boolean,
    form: ProviderForm.State,
    problem: Schema.NullOr(Schema.String),
    // The issue link offered under a refused status page, until it changes.
    request: Schema.NullOr(Schema.String)
  }),
  message: ProviderDialogMessage,
  events: ProviderDialogEvents,
  queries: {
    // Reads the status page once typing pauses, so the dialog can say what
    // it found before anything is saved. Saving reads it again.
    inspected: {
      query: InspectStatusPage,
      debounce: "600 millis",
      args: ({ model, props }) => model.open ? pageToCheck(props.provider, model.form) : undefined
    },
    // Tries the probe address the same way. What it finds is only shown.
    // Without `dropPrevious` a changed address would show the last one's
    // answer until its own is in.
    tried: {
      query: CheckProbeAddress,
      debounce: "600 millis",
      dropPrevious: true,
      args: ({ model, props }) => model.open ? probeToCheck(props.provider, model.form) : undefined
    }
  }
}).make({
  init: ($) => ({
    open: false,
    step: "form" as const,
    picked: [],
    starterGroup: "",
    namingGroup: false,
    form: ProviderForm.init(valuesOf($.props.provider, $.props.groups[0] ?? "")),
    problem: null,
    request: null
  }),
  update: {
    // Every opening starts from the saved provider, not a stale draft.
    RequestedOpenProviderDialog: ($) =>
      $.evolve({
        open: true,
        // All starters begin ticked, as Export does: one press adds them.
        step: $.props.provider === null && $.props.emptyList ? "starters" : "form",
        picked: starterProviders.map(({ id }) => id),
        starterGroup: "",
        namingGroup: false,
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
      $.evolve({ form: ProviderForm.reject($.model.form, { statusUrl: [message] }), request }),
    ToggledStarter: ($, { id, picked }) =>
      $.evolve({
        picked: picked ? [...$.model.picked, id] : $.model.picked.filter((other) => other !== id),
        problem: null
      }),
    ClickedAddStarters: ($) =>
      $.model.picked.length === 0
        ? $.model
        : $.evolve({ problem: null }).run(
          AddStarterProviders.make({ ids: $.model.picked, group: $.model.starterGroup })
        ),
    NamedStarterGroup: ($, { value }) => $.evolve({ starterGroup: value }),
    PickedGroup: ($, { group }) =>
      $.evolve({ namingGroup: group === null, form: ProviderForm.change("group", group ?? "") }),
    SucceededAddStarters: ($) => $.evolve({ open: false }),
    // The button that was pressed leaves with its step, so focus moves on to
    // the form's first field.
    ClickedAddOwn: ($) =>
      // A group already typed for the starters comes along.
      $.evolve({ step: "form", problem: null, form: ProviderForm.change("group", $.model.starterGroup) }).run(
        HtmlCommand.focus(NameField, () => ProviderDialogMessage.FocusedNameField())
      ),
    FocusedNameField: ($) => $.model
  },
  view: (h, model) => {
    const checking = pageToCheck(h.props.provider, model.form) !== undefined
    const inspected = h.queries.inspected
    const { fields } = ProviderForm.validate(model.form, checking ? { statusUrl: statusUrlChecks(inspected) } : {})
    const saving = h.isRunning(SaveProvider)
    const editing = h.props.provider !== null
    const { groups } = h.props
    const invalid = FieldName.literals.filter((name) => fields[name]._tag === "Invalid").length
    // What checking found, for the address in the field.
    const decoded = checking && AsyncResult.isSuccess(inspected) ? inspected.value : null
    // The platform request offered under a refused page, whether the check
    // before saving refused it or the save did.
    const request = model.request ?? (checking ? checkedPlatformRequest(inspected) : null)
    const tried = probeToCheck(h.props.provider, model.form) === undefined ? null : probeCheck(h.queries.tried, "browser")
    const { group } = model.form.values
    const newGroup = groups.length === 0 || model.namingGroup || (group !== "" && !groups.includes(group))

    const field = (name: FieldName, options: { readonly label?: string; readonly aside?: View.Input<never> } = {}) => {
      const { hint, label, optional, placeholder } = fieldLabels[name]
      const result = fields[name]
      const found = name === "statusUrl" && decoded !== null && result._tag === "Valid"
      const check = name === "probeUrl" ? tried : null
      const aside = options.aside ?? (optional ? "optional" : null)
      return Field(h, {
        key: name,
        props: { invalid: result._tag === "Invalid", described: hint !== null },
        view: (part) =>
          part.root(h.div.class("field", (found || check?.tone === "up") && "field--decoded")).children(
            h.div.class("field__top").children(
              part.label(h.label).children(options.label ?? label),
              aside !== null && h.span.class("field__aside").children(aside)
            ),
            Input(h, {
              element: part.control(name === "name" ? h.input.ref(NameField) : h.input),
              props: { value: result.value, disabled: saving },
              onUpdate: ({ value }) => ProviderDialogMessage.ChangedProviderField({ name, value })
            }).class(name === "statusUrl" || name === "probeUrl" ? "mono" : undefined).attrs({
              name,
              placeholder,
              autocomplete: "off",
              type: name === "statusUrl" || name === "probeUrl" ? "url" : "text"
            }).on("blur", ProviderDialogMessage.LeftProviderField({ name })),
            result._tag === "Invalid"
              ? part.error(h.p.class("field__error"))?.children(result.errors[0])
              : name === "probeUrl"
              // The status line is always there, since screen readers only
              // announce changes to one they already know.
              ? part.description(h.div)?.children(
                check === null && h.p.class("field__hint").children(hint),
                h.div.attr("role", "status").children(
                  check !== null && h.p.key(check.tone).class("field__check", `field__check--${check.tone}`).children(
                    check.tone !== "pending" && checkIcons[check.tone](h),
                    h.span(check.message)
                  )
                )
              )
              : name === "statusUrl" && result._tag === "Validating"
              ? h.p.class("field__check", "field__check--pending").attr("role", "status").children("Reading the page…")
              : found && decoded !== null
              ? h.p.class("field__check").attr("role", "status").children(
                CheckIcon(h),
                h.span(`${decodedLabel(decoded)} · currently `, h.strong(decoded.status.description))
              )
              : hint !== null && part.description(h.p.class("field__hint"))?.children(hint),
            name === "statusUrl" && result._tag === "Invalid" && request !== null &&
              h.p.class("field__hint field__request").children(
                "Hosted somewhere hearsay doesn't read yet? ",
                h.a.attrs({ href: request, target: "_blank", rel: "noopener noreferrer" }).children(
                  "Request this platform ↗"
                )
              )
          )
      })
    }

    // Groups already in use, as pills, with "New…" for one that isn't.
    const groupField = groups.length === 0
      ? field("group")
      : h.div.class("field").children(
        h.span.class("field__top").attr("id", h.id("group-label")).children(h.span.class("field__label").children("Group")),
        h.div.class("choices").attrs({ role: "radiogroup", "aria-labelledby": h.id("group-label") }).children(
          [
            { key: "none", label: "None", value: "", on: !newGroup && group === "" },
            ...groups.map((name) => ({ key: `group:${name}`, label: name, value: name, on: !newGroup && group === name })),
            { key: "new", label: "New…", value: null, on: newGroup }
          ].map((choice) =>
            h.button.key(choice.key).class("choices__choice")
              .attrs({ type: "button", role: "radio", "aria-checked": choice.on ? "true" : "false", title: choice.label })
              .disabled(saving)
              .on("click", ProviderDialogMessage.PickedGroup({ group: choice.value }))
              .children(choice.label)
          )
        ),
        newGroup && field("group", { label: "New group name" })
      )

    const adding = h.isRunning(AddStarterProviders)
    const picked = model.picked.length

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
              dialog.popup(h.div.class("popup", "popup--form", model.step === "starters" && "popup--export")).children(
                model.step === "starters" ? Form(h, {
                  key: "starters",
                  onEmit: { Submitted: () => ProviderDialogMessage.ClickedAddStarters() },
                  view: (form) => form.root(h.form.class("starters-form")).children(
                  h.header.class("popup__header").key("starters-header").children(
                    h.div(
                      dialog.title(h.h2).children("Add providers"),
                      dialog.description(h.p.class("popup__lede")).children(
                        "Start with a few common ones, or add your own."
                      )
                    ),
                    dialog.close(h.button.class("popup__close")).attr("aria-label", "Close").children(CloseIcon(h))
                  ),
                  h.ul.class("export__list", "starters").key("starters-list").children(
                    starterProviders.map((provider) => {
                      const ids = { name: h.id("starter", provider.id), detail: h.id("starter-detail", provider.id) }
                      return h.li.key(provider.id).children(
                        h.label.class("export__row", "export__row--provider").children(
                          // A checkbox named by the text beside it, with the
                          // row as its label, as in the export dialog.
                          Checkbox(h, {
                            key: `starter:${provider.id}`,
                            props: { checked: model.picked.includes(provider.id), disabled: adding },
                            onEmit: {
                              Toggled: ({ checked }) =>
                                ProviderDialogMessage.ToggledStarter({ id: provider.id, picked: checked })
                            },
                            view: (checkbox) =>
                              checkbox.root(
                                h.button.class("check").attrs({ "aria-labelledby": ids.name, "aria-describedby": ids.detail })
                              ).children(checkbox.indicator(h.span.class("check__mark")).children(TickIcon(h)))
                          }),
                          h.span.class("export__text").children(
                            h.span.class("export__label").attr("id", ids.name).children(provider.name),
                            h.span.class("export__meta").attr("id", ids.detail).children(
                              h.span.class("export__host").children(host(provider.statusUrl)),
                              h.span.class("export__kind").children(kindNames[provider.kind])
                            )
                          )
                        )
                      )
                    })
                  ),
                  h.div.class("field", "starter-group").key("starters-group").children(
                    h.div.class("field__top").children(
                      h.label.attr("for", h.id("starter-group")).children("Group"),
                      h.span.class("field__aside").children("optional")
                    ),
                    h.input.attrs({
                      id: h.id("starter-group"),
                      name: "starterGroup",
                      type: "text",
                      autocomplete: "off",
                      maxlength: "40",
                      placeholder: "work"
                    }).value(model.starterGroup).disabled(adding)
                      .on("input", ({ value }) => ProviderDialogMessage.NamedStarterGroup({ value }))
                  ),
                  h.footer.class("popup__footer").key("starters-footer").children(
                    Button(h, { props: { disabled: adding } })
                      .class("button button--plain")
                      .on("click", ProviderDialogMessage.ClickedAddOwn())
                      .children("Add your own"),
                    model.problem !== null && h.p.class("form__problem").attr("role", "alert").children(model.problem),
                    dialog.initialFocus(
                      h.button.class("button").attr("type", "submit")
                        .disabled(picked === 0 || adding)
                    ).children(
                      adding ? "Adding…" : picked === 0 ? "Add providers" : `Add ${count(picked, "provider")}`
                    )
                  )
                  )
                }) : [
                h.header.class("popup__header").children(
                  h.div(
                    dialog.title(h.h2).children(editing ? `Edit ${h.props.provider?.name ?? ""}` : "Add a provider"),
                    dialog.description(h.p.class("popup__lede")).children(
                      editing
                        ? "Change where hearsay looks. A new status page is read before it's saved."
                        : "Paste a status page. hearsay reads it before you save."
                    )
                  ),
                  dialog.close(h.button.class("popup__close")).attr("aria-label", "Close").children(CloseIcon(h))
                ),
                Form(h, {
                  onEmit: { Submitted: () => ProviderDialogMessage.SubmittedProviderForm() },
                  view: (form) =>
                    // `novalidate`: these rules are the only ones, the same
                    // in tests as in the browser.
                    form.root(h.form.attr("novalidate", "")).children(
                      h.div.class("popup__fields").children(
                        field("name"),
                        field("statusUrl", {
                          aside: decoded === null ? undefined : kindNames[decoded.kind]
                        }),
                        field("probeUrl"),
                        groupField
                      ),
                      h.footer.class("popup__footer").children(
                        h.p.class("form__problem").attr("role", "alert").children(
                          model.problem ??
                            (model.form.submitted && invalid > 0 ? `Fix ${count(invalid, "field")} to save` : "")
                        ),
                        h.div.class("form__actions").children(
                          Button(h, { element: dialog.close(h.button.class("button button--plain")) }).children("Cancel"),
                          Button(h, { props: { type: "submit", disabled: saving } })
                            .class("button", model.form.submitted && invalid > 0 && "button--dim")
                            .children(saving ? "Saving…" : editing ? "Save changes" : "Save & start polling")
                        )
                      )
                    )
                })
                ]
              )
            )
          )
        )
    })
  }
})

const CheckIcon = <M>(h: Html.H<M>) =>
  h.svg.attrs({ width: "14", height: "14", viewBox: "0 0 14 14", "aria-hidden": "true" }).children(
    h.path.attrs({
      d: "M2.5 7.5l3 3 6-7",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.8",
      "stroke-linecap": "round",
      "stroke-linejoin": "round"
    })
  )

// The hollow bar "reachable" gets on the board.
const HiddenIcon = <M>(h: Html.H<M>) =>
  h.svg.attrs({ width: "14", height: "14", viewBox: "0 0 14 14", "aria-hidden": "true" }).children(
    h.path.attrs({ d: "M4.5 2h5v10h-5z", fill: "none", stroke: "currentColor", "stroke-width": "1.5" })
  )

const TroubleIcon = <M>(h: Html.H<M>) =>
  h.svg.attrs({ width: "14", height: "14", viewBox: "0 0 14 14", "aria-hidden": "true" }).children(
    h.path.attrs({ d: "M7 2v6M7 10.5v1.5", fill: "none", stroke: "currentColor", "stroke-width": "1.8" })
  )

const checkIcons = { up: CheckIcon, hidden: HiddenIcon, trouble: TroubleIcon }

const CloseIcon = <M>(h: Html.H<M>) =>
  h.svg.attrs({ width: "20", height: "20", viewBox: "0 0 20 20", "aria-hidden": "true" }).children(
    h.path.attrs({ d: "M5 5l10 10M15 5L5 15", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round" })
  )
