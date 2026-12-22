import { Provider, ProvidersTag } from "@hearsay/core/domain/Provider"
import { decodeProviderList } from "@hearsay/core/domain/ProviderList"
import { count } from "@hearsay/core/format"
import { defaultImportMode, ImportMode, importCountsLabel, planImport } from "@hearsay/core/providers/ImportPlan"
import { ProviderStore } from "@hearsay/core/providers/services/ProviderStore"
import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand, HtmlFiles } from "effect/ui/html"
import { AlertDialog, makeRadioGroup } from "effect/ui/kit"
import { ExportDialog } from "./ExportDialog.ts"

export const ProviderBackupMessage = UiSchema.TaggedEnum({
  ClickedImport: {},
  // A `File` isn't plain data: it rides on a message to a Command and never
  // reaches the Model.
  ChoseFiles: { files: Schema.Array(Schema.instanceOf(File)) },
  ReadProviderFile: { name: Schema.String, providers: Schema.Array(Provider) },
  RejectedProviderFile: { name: Schema.String, message: Schema.String },
  PickedImportMode: { mode: ImportMode },
  ClickedConfirmImport: {},
  SucceededImportProviders: {},
  FailedImportProviders: { message: Schema.String },
  RequestedCloseBackupDialog: {},
  FocusedImportButton: {}
})

// What the dialog shows: nothing, a file being read, a decoded file waiting
// for the user to say how it meets the list, or why an import couldn't
// happen.
export const BackupDialog = UiSchema.TaggedEnum({
  Closed: {},
  Reading: { name: Schema.String },
  Confirming: { name: Schema.String, providers: Schema.Array(Provider) },
  Problem: { title: Schema.String, message: Schema.String }
})

// Reads a chosen file and decodes it with the same Schema as the saved
// list. `switch`: choosing another file stops reading the first.
export const ReadProviderFile = Command.make(
  "providers/ReadProviderFile",
  { args: { file: Schema.instanceOf(File) }, mode: "switch" },
  ({ file }) =>
    HtmlFiles.readAsText(file).pipe(
      Effect.mapError(() => ({ message: "The file couldn't be read." })),
      Effect.flatMap(decodeProviderList),
      Effect.match({
        onSuccess: (providers) => ProviderBackupMessage.ReadProviderFile({ name: file.name, providers }),
        onFailure: ({ message }) => ProviderBackupMessage.RejectedProviderFile({ name: file.name, message })
      })
    )
)

// Writes the file into the saved list in one of the two ways the dialog
// offers: added to it by id, the file's copy winning, or replacing it. An
// add plans against the store rather than the page, so it merges into
// what's saved; a replace reads nothing, so it recovers a saved list that
// can't be read, which the store sets aside first.
export class ImportProviders extends Command.Service<ImportProviders>()(
  "providers/ImportProviders",
  {
    args: { providers: Schema.Array(Provider), mode: ImportMode },
    success: ProviderBackupMessage,
    invalidates: () => [ProvidersTag]
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const store = yield* ProviderStore
      return ({ providers, mode }) =>
        (mode === "add" ? store.list.pipe(Effect.map((current) => planImport(current, providers, mode))) : Effect.succeed(planImport([], providers, mode)))
          .pipe(
          Effect.flatMap((plan) => store.replaceAll(plan.providers)),
          Effect.match({
            onSuccess: () => ProviderBackupMessage.SucceededImportProviders(),
            onFailure: (error) => ProviderBackupMessage.FailedImportProviders({ message: error.message })
          })
        )
    })
  )
}

// A radio group whose values are the two import modes, so a message can't
// carry anything else.
const ModeRadios = makeRadioGroup({ value: ImportMode })

// The Import button, so focus can come back to it: the file picker's own
// input takes focus and leaves, so the dialog has nothing to go back to.
const ImportButton = Html.ref("ProviderBackup.import", "button")

const closed = BackupDialog.Closed()

// The Export dialog, the Import button, and the alert dialog that asks how
// an imported file meets the list, or says why one couldn't happen.
export const ProviderBackup = Html.component({
  name: "ProviderBackup",
  // The list as it is now, or empty when it couldn't be read.
  // `importOnly` leaves Export out, where there's nothing to export, and always
  // adds: another tab may have saved a list since this one was read.
  props: Schema.Struct({ providers: Schema.Array(Provider), importOnly: Schema.optionalKey(Schema.Boolean) }),
  model: Schema.Struct({
    dialog: BackupDialog,
    // How a confirmed import meets the list. Set when the file is read.
    mode: ImportMode,
    // Whether the dialog offers both ways to import. Decided when the file
    // is read, because a list that can't be read later looks empty: the
    // choice stays, so replacing can still recover it.
    choices: Schema.Boolean,
    problem: Schema.NullOr(Schema.String)
  }),
  message: ProviderBackupMessage
}).make({
  init: () => ({ dialog: closed, mode: "replace" as const, choices: false, problem: null }),
  update: {
    // A button opens the picker: it reads and focuses like the buttons
    // beside it.
    ClickedImport: ($) =>
      $.run(HtmlFiles.pick(({ files }) => ProviderBackupMessage.ChoseFiles({ files }), {
        accept: [".json", "application/json"]
      })),
    ChoseFiles: ($, { files: [file] }) =>
      file === undefined
        ? $.model
        : $.evolve({ dialog: BackupDialog.Reading({ name: file.name }) }).run(ReadProviderFile.make({ file })),
    // A file smaller than the list is most likely a selection, so adding is
    // where the dialog starts; the user can pick the other way. A list with
    // nothing on it makes the two the same, so it asks nothing.
    ReadProviderFile: ($, { name, providers }) =>
      $.evolve({
        dialog: BackupDialog.Confirming({ name, providers }),
        mode: $.props.importOnly ? "add" : defaultImportMode($.props.providers, providers),
        choices: $.props.providers.length > 0,
        problem: null
      }),
    RejectedProviderFile: ($, { name, message }) =>
      $.evolve({ dialog: BackupDialog.Problem({ title: `Couldn't import ${name}`, message }) }),
    PickedImportMode: ($, { mode }) => $.evolve({ mode }),
    ClickedConfirmImport: ($) =>
      $.model.dialog._tag === "Confirming"
        ? $.evolve({ problem: null }).run(
          ImportProviders.make({ providers: $.model.dialog.providers, mode: $.model.mode })
        )
        : $.model,
    SucceededImportProviders: ($) =>
      $.evolve({ dialog: closed }).run(HtmlCommand.focus(ImportButton, () => ProviderBackupMessage.FocusedImportButton())),
    FailedImportProviders: ($, { message }) => $.evolve({ problem: message }),
    RequestedCloseBackupDialog: ($) =>
      $.evolve({ dialog: closed, problem: null }).run(
        HtmlCommand.focus(ImportButton, () => ProviderBackupMessage.FocusedImportButton())
      ),
    FocusedImportButton: ($) => $.model
  },
  view: (h, model) => {
    const { dialog } = model
    const current = h.props.providers
    const importing = h.isRunning(ImportProviders)
    const confirm = h.button.class("button").disabled(importing).on("click", ProviderBackupMessage.ClickedConfirmImport())

    // The two ways a file can meet the list, each saying what it would do
    // to it: adding keeps the providers the file doesn't have, replacing
    // drops them.
    const choices = (providers: ReadonlyArray<Provider>): ReadonlyArray<{
      readonly value: ImportMode
      readonly title: string
      readonly detail: string
      readonly counts: string
    }> => [
      {
        value: "add",
        title: "Add to my list",
        detail: "Your providers stay. Where the file has one with the same id, its copy replaces yours.",
        counts: importCountsLabel(planImport(current, providers, "add"))
      },
      {
        value: "replace",
        title: "Replace my list",
        detail: "Your list becomes exactly the file's: its providers, order and folders.",
        counts: importCountsLabel(planImport(current, providers, "replace"))
      }
    ]

    return h.div.class("backup").children(
      !h.props.importOnly && ExportDialog(h, { key: "export", props: { providers: current } }),
      h.button.ref(ImportButton).class("button", h.props.importOnly ? "button--quiet" : "button--plain")
        .attrs({ type: "button", title: "Add providers from a file you exported, or replace your list with it" })
        .disabled(dialog._tag === "Reading" || importing)
        .on("click", ProviderBackupMessage.ClickedImport())
        .children(dialog._tag === "Reading" ? "Reading…" : h.props.importOnly ? "Import a list" : "Import"),
      AlertDialog(h, {
        props: { open: dialog._tag === "Confirming" || dialog._tag === "Problem" },
        onEmit: {
          RequestedOpen: () => undefined,
          RequestedClose: () => ProviderBackupMessage.RequestedCloseBackupDialog(),
          Settled: () => undefined
        },
        view: (parts) =>
          h.div.class("dialog-anchor").children(parts.portal(h.div)?.children(
            parts.backdrop(h.div.class("backdrop")),
            parts.viewport(h.div.class("viewport")).children(
              parts.popup(h.div.class("popup popup--small")).children(
                BackupDialog.match(dialog, {
                  Closed: () => null,
                  Reading: () => null,
                  Problem: ({ message, title }) => [
                    parts.title(h.h2).children(title),
                    parts.description(h.p.class("muted")).children(message),
                    h.div.class("form__actions").children(
                      parts.initialFocus(parts.close(h.button.class("button"))).children("OK")
                    )
                  ],
                  Confirming: ({ name, providers }) => [
                    parts.title(h.h2).children(`Import ${count(providers.length, "provider")}?`),
                    ...(!model.choices
                      ? [parts.description(h.p.class("muted")).children(
                        model.mode === "add"
                          ? `This adds the ${count(providers.length, "provider")} in ${name} to your list.`
                          : `The ${count(providers.length, "provider")} in ${name} become your list.`
                      )]
                      : [
                        parts.description(h.p.class("muted")).children(`What should ${name} do to your list?`),
                        ModeRadios(h, {
                          props: { value: model.mode, items: [{ value: "add" }, { value: "replace" }], disabled: importing },
                          onEmit: { Picked: ({ value }) => ProviderBackupMessage.PickedImportMode({ mode: value }) },
                          view: (radios) =>
                            radios.root(h.div.class("import-choices")).attr("aria-label", `How to import ${name}`)
                              .children(
                                choices(providers).map(({ value, title, detail, counts }) =>
                                  h.label.key(value).class("import-choice").children(
                                    radios.radio({ element: h.button.class("radio"), value }).children(
                                      radios.indicator({ element: h.span.class("radio__dot"), value, keepMounted: true })
                                    ),
                                    h.span.class("import-choice__text").children(
                                      h.span.class("import-choice__title").children(title),
                                      h.span.class("import-choice__detail").children(detail),
                                      h.span.class("import-choice__counts").children(counts)
                                    )
                                  )
                                )
                              )
                        })
                      ]),
                    model.problem !== null && h.p.class("form__problem").attr("role", "alert").children(model.problem),
                    h.div.class("form__actions").children(
                      parts.initialFocus(parts.close(h.button.class("button button--quiet"))).children("Cancel"),
                      !model.choices
                        ? confirm.children(importing ? "Importing…" : "Import")
                        : confirm.children(
                          importing ? "Importing…" : model.mode === "add" ? "Add to my list" : "Replace my list"
                        )
                    )
                  ]
                })
              )
            )
          ))
      })
    )
  }
})
