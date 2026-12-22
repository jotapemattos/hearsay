import { Provider, ProviderDraft, type ProviderStoreError, ProvidersTag } from "@hearsay/core/domain/Provider"
import {
  draftOf,
  FieldName,
  fieldLabels,
  makeSaveDraft,
  platformRequest,
  probeCheck,
  probeToCheck,
  ProviderForm,
  statusUrlProblem,
  valuesOf
} from "@hearsay/core/providers/ProviderForm"
import { CheckProbeAddress } from "@hearsay/core/queries/CheckProbeAddress"
import { ListProviders } from "@hearsay/core/queries/ListProviders"
import { OpenTui, OpenTuiCommand, OpenTuiSubscription } from "@effect/ui-opentui"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { color } from "../components/theme.ts"

// The web's add and edit dialog as a screen of its own: the same rules,
// labels and save, drawn as terminal fields.

const fields = FieldName.literals

export const ProviderEditorMessage = UiSchema.TaggedEnum({
  ChangedProviderField: { name: FieldName, value: Schema.String },
  LeftProviderField: { name: FieldName },
  RequestedNextField: {},
  RequestedPreviousField: {},
  RequestedSave: {},
  RequestedCancel: {},
  SucceededSaveProvider: { provider: Provider },
  FailedSaveProvider: { message: Schema.String },
  // The status page isn't one hearsay can read: shown on its field, with
  // a link to request its platform when it may be on one hearsay doesn't know.
  RejectedStatusUrl: { message: Schema.String, request: Schema.NullOr(Schema.String) },
  RequestedCopyRequest: {},
  CopiedRequest: { status: Schema.Literals(["written", "sent", "unsupported", "failed"]) }
})
export type ProviderEditorMessage = typeof ProviderEditorMessage.Type

// The terminal's own version of the web's Command: the shared save,
// answered with this screen's messages.
export class SaveProvider extends Command.Service<SaveProvider>()(
  "providers/SaveProvider",
  {
    args: { id: Schema.NullOr(Schema.String), draft: ProviderDraft },
    success: ProviderEditorMessage,
    invalidates: () => [ProvidersTag]
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const saveDraft = yield* makeSaveDraft
      return ({ draft, id }) =>
        saveDraft(id, draft).pipe(
          Effect.match({
            onSuccess: (provider) => ProviderEditorMessage.SucceededSaveProvider({ provider }),
            onFailure: (error) =>
              error._tag === "ProviderStoreError"
                ? ProviderEditorMessage.FailedSaveProvider({ message: error.message })
                : ProviderEditorMessage.RejectedStatusUrl({ message: statusUrlProblem(error), request: platformRequest(error) })
          })
        )
    })
  )
}

const back = Router.Back.make().pipe(Command.asNoop)

const step = (focus: FieldName, by: number): FieldName =>
  fields[(fields.indexOf(focus) + by + fields.length) % fields.length] ?? focus

// Typing goes to the field, so these work while typing. Enter saves from
// any field; it's heard here rather than as a field's \`enter\` event, so
// there's one rule for every field.
const keys = [
  { key: "return", message: ProviderEditorMessage.RequestedSave(), whileTyping: true },
  { key: "enter", message: ProviderEditorMessage.RequestedSave(), whileTyping: true },
  { key: "tab", shift: false, message: ProviderEditorMessage.RequestedNextField(), whileTyping: true },
  { key: "down", message: ProviderEditorMessage.RequestedNextField(), whileTyping: true },
  { key: "tab", shift: true, message: ProviderEditorMessage.RequestedPreviousField(), whileTyping: true },
  { key: "up", message: ProviderEditorMessage.RequestedPreviousField(), whileTyping: true },
  { key: "escape", message: ProviderEditorMessage.RequestedCancel(), whileTyping: true },
  // Not every terminal opens links, so the request link can be copied. A
  // plain letter would be typed into the field.
  { key: "o", ctrl: true, message: ProviderEditorMessage.RequestedCopyRequest(), whileTyping: true }
]

// OpenTUI can't hold a link longer than this: past it the text stays, unlinked.
const maxLinkBytes = 512
const linkable = (url: string) => new TextEncoder().encode(url).length <= maxLinkBytes

const copyNotice = {
  written: "Copied the request link.",
  sent: "Copied the request link.",
  unsupported: "There's no clipboard to copy to here.",
  failed: "Couldn't copy the request link."
} as const

const checkColor = { pending: color.muted, up: color.green, hidden: color.muted, trouble: color.yellow }

// The form itself. It starts from its props, so it's drawn only once the
// provider list is in: see `ProviderFormScreen`.
export const ProviderEditor = OpenTui.component({
  name: "ProviderEditor",
  props: Schema.Struct({
    // Null adds one.
    provider: Schema.NullOr(Provider),
    // The group a new provider starts in: the first one in use.
    group: Schema.String
  }),
  model: Schema.Struct({
    form: ProviderForm.State,
    focus: FieldName,
    problem: Schema.NullOr(Schema.String),
    // A save is checking the page: Enter again would save twice.
    saving: Schema.Boolean,
    // The issue link offered under a refused status page, until it changes.
    request: Schema.NullOr(Schema.String),
    // What copying the link did, shown until the link goes.
    copied: Schema.NullOr(Schema.String)
  }),
  message: ProviderEditorMessage,
  queries: {
    // Tries the probe address once typing pauses, to say how it answers. It
    // never holds back a save. Without `dropPrevious` a changed address would
    // show the last one's answer until its own is in.
    tried: {
      query: CheckProbeAddress,
      debounce: "600 millis",
      dropPrevious: true,
      args: ({ model, props }) => probeToCheck(props.provider, model.form)
    }
  }
}).make({
  init: ($) => ({ form: ProviderForm.init(valuesOf($.props.provider, $.props.group)), focus: "name", problem: null, saving: false, request: null, copied: null }),
  update: {
    ChangedProviderField: ($, { name, value }) =>
      name === "statusUrl"
        ? $.evolve({ form: ProviderForm.change(name, value), request: null, copied: null })
        : $.evolve({ form: ProviderForm.change(name, value) }),
    LeftProviderField: ($, { name }) => $.evolve({ form: ProviderForm.blur(name) }),
    RequestedNextField: ($) => $.evolve({ focus: step($.model.focus, 1) }),
    RequestedPreviousField: ($) => $.evolve({ focus: step($.model.focus, -1) }),
    RequestedSave: ($) => {
      if ($.model.saving) return $.model
      const form = ProviderForm.submit($.model.form)
      return Option.match(draftOf(form), {
        // Every field now shows its error; the cursor goes to the first.
        onNone: () => {
          const { fields: results } = ProviderForm.validate(form)
          return $.evolve({ form, focus: fields.find((name) => results[name]._tag === "Invalid") ?? $.model.focus })
        },
        onSome: (draft) =>
          $.evolve({ form, problem: null, saving: true }).run(
            SaveProvider.make({ id: $.props.provider?.id ?? null, draft })
          )
      })
    },
    RequestedCancel: ($) => $.run(back),
    SucceededSaveProvider: ($) => $.run(back),
    FailedSaveProvider: ($, { message }) => $.evolve({ problem: message, saving: false }),
    // `reject` shows the error on the field until its value changes.
    RejectedStatusUrl: ($, { message, request }) =>
      $.evolve({
        form: ProviderForm.reject($.model.form, { statusUrl: [message] }),
        focus: "statusUrl",
        saving: false,
        request,
        copied: null
      }),
    RequestedCopyRequest: ($) =>
      $.model.request === null
        ? $.model
        : $.run(OpenTuiCommand.writeClipboardText($.model.request, ({ status }) => ProviderEditorMessage.CopiedRequest({ status }))),
    CopiedRequest: ($, { status }) => $.model.request === null ? $.model : $.evolve({ copied: copyNotice[status] })
  },
  subscriptions: () => [OpenTuiSubscription.shortcuts(keys)],
  head: ({ props }) => [Head.title(props.provider === null ? "Add a provider · hearsay" : `Edit ${props.provider.name} · hearsay`)],
  view: (h, model) => {
    const { fields: results } = ProviderForm.validate(model.form)
    const { saving } = model
    const tried = probeToCheck(h.props.provider, model.form) === undefined ? null : probeCheck(h.queries.tried, "terminal")

    const field = (name: FieldName) => {
      const { hint, label, optional, placeholder } = fieldLabels[name]
      const result = results[name]
      const focused = model.focus === name
      return h.box.key(name).style({ flexDirection: "column", flexShrink: 0, marginTop: 1 }).children(
        h.text.style({ fg: focused ? color.text : color.muted }).children(h.b(optional ? `${label} (optional)` : label)),
        h.input
          .value(result.value)
          .placeholder(placeholder)
          .focused(focused && !saving)
          .style({ flexGrow: 1, backgroundColor: focused ? color.selectedBg : undefined, textColor: focused ? color.selected : undefined })
          .on("input", ({ value }) => ProviderEditorMessage.ChangedProviderField({ name, value }))
          .on("blur", ProviderEditorMessage.LeftProviderField({ name })),
        result._tag === "Invalid"
          ? h.text.style({ fg: color.red }).children(result.errors[0] ?? "")
          : name === "probeUrl" && tried !== null
          ? h.text.style({ fg: checkColor[tried.tone] }).children(tried.message)
          : focused && hint !== null
          ? h.text.style({ fg: color.muted }).children(hint)
          : null,
        name === "statusUrl" && model.request !== null && h.text.style({ fg: color.muted }).children(
          "Hosted somewhere hearsay doesn't read yet? ",
          h.a("Request this platform ↗").href(linkable(model.request) ? model.request : undefined),
          model.copied === null ? "" : `  ${model.copied}`
        )
      )
    }

    const footer = h.text.style({ fg: color.muted }).children(
      h.b("Tab"), " next field  ", h.b("Enter"), " save  ", h.b("Esc"), " cancel",
      ...(model.request === null ? [] : ["  ", h.b("^O"), " copy request link"])
    )

    return h.box
      .style({ flexDirection: "column", paddingX: 1, border: true, flexGrow: 1 })
      .title(h.props.provider === null ? " Add a provider " : ` Edit ${h.props.provider.name} `)
      .children(
        h.scrollbox.style({ flexGrow: 1, focusable: false }).children(...fields.map(field)),
        saving && h.text.style({ fg: color.muted }).children("Checking the status page…"),
        model.problem !== null && h.text.style({ fg: color.red }).children(model.problem),
        footer
      )
  }
})

const editedOf = (result: AsyncResult.AsyncResult<ReadonlyArray<Provider>, ProviderStoreError>, id: string | null) =>
  AsyncResult.isSuccess(result) && id !== null ? result.value.find((provider) => provider.id === id) : undefined

// The screen: waits for the provider list, then draws the form from the
// provider it edits, or blanks.
export const ProviderFormScreen = OpenTui.component({
  name: "ProviderFormScreen",
  props: Schema.Struct({ id: Schema.NullOr(Schema.String) }),
  model: Schema.Null,
  message: UiSchema.TaggedEnum({}),
  queries: { providers: { query: ListProviders, args: () => ({}) } }
}).make({
  init: () => null,
  update: {},
  view: (h) =>
    AsyncResult.match(h.queries.providers, {
      onInitial: () => h.text.style({ fg: color.muted }).children("Loading…"),
      onFailure: () => h.text.style({ fg: color.red }).children("The provider list couldn't be loaded."),
      onSuccess: ({ value }) => {
        const provider = editedOf(h.queries.providers, h.props.id)
        return h.props.id !== null && provider === undefined
          ? h.text.style({ fg: color.muted }).children(`Nothing is listed as “${h.props.id}”.`)
          : ProviderEditor(h, {
            key: provider?.id ?? "new",
            props: { provider: provider ?? null, group: value[0]?.group ?? "" }
          })
      }
    })
})
