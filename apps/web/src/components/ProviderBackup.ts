import { Provider, ProvidersTag } from "@hearsay/core/domain/Provider"
import { decodeProviderList } from "@hearsay/core/domain/ProviderList"
import { count } from "@hearsay/core/format"
import { ProviderStore } from "@hearsay/core/providers/services/ProviderStore"
import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlFiles } from "effect/ui/html"
import { AlertDialog } from "effect/ui/kit"
import { ExportDialog } from "./ExportDialog.ts"

export const ProviderBackupMessage = UiSchema.TaggedEnum({
  ClickedImport: {},
  // A `File` isn't plain data: it rides on a message to a Command and never
  // reaches the Model.
  ChoseFiles: { files: Schema.Array(Schema.instanceOf(File)) },
  ReadProviderFile: { name: Schema.String, providers: Schema.Array(Provider) },
  RejectedProviderFile: { name: Schema.String, message: Schema.String },
  ClickedConfirmImport: {},
  SucceededImportProviders: {},
  FailedImportProviders: { message: Schema.String },
  RequestedCloseBackupDialog: {}
})

// What the dialog shows: nothing, a file being read, a decoded file waiting
// to replace the list, or why an import couldn't happen.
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

// Import replaces the whole list with the file's: a file is a complete
// list, exported from here or another browser, and the result is exactly
// it, order and groups included. The store sets aside a saved list it
// can't read before writing over it.
export class ImportProviders extends Command.Service<ImportProviders>()(
  "providers/ImportProviders",
  {
    args: { providers: Schema.Array(Provider) },
    success: ProviderBackupMessage,
    invalidates: () => [ProvidersTag]
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const store = yield* ProviderStore
      return ({ providers }) =>
        store.replaceAll(providers).pipe(
          Effect.match({
            onSuccess: () => ProviderBackupMessage.SucceededImportProviders(),
            onFailure: (error) => ProviderBackupMessage.FailedImportProviders({ message: error.message })
          })
        )
    })
  )
}

const closed = BackupDialog.Closed()

// The Export dialog, the Import button, and the alert dialog that confirms
// an import or says why one couldn't happen.
export const ProviderBackup = Html.component({
  name: "ProviderBackup",
  // The list as it is now, or empty when it couldn't be read.
  props: Schema.Struct({ providers: Schema.Array(Provider) }),
  model: Schema.Struct({ dialog: BackupDialog, problem: Schema.NullOr(Schema.String) }),
  message: ProviderBackupMessage
}).make({
  init: () => ({ dialog: closed, problem: null }),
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
    ReadProviderFile: ($, { name, providers }) =>
      $.evolve({ dialog: BackupDialog.Confirming({ name, providers }), problem: null }),
    RejectedProviderFile: ($, { name, message }) =>
      $.evolve({ dialog: BackupDialog.Problem({ title: `Couldn't import ${name}`, message }) }),
    ClickedConfirmImport: ($) =>
      $.model.dialog._tag === "Confirming"
        ? $.evolve({ problem: null }).run(ImportProviders.make({ providers: $.model.dialog.providers }))
        : $.model,
    SucceededImportProviders: ($) => $.evolve({ dialog: closed }),
    FailedImportProviders: ($, { message }) => $.evolve({ problem: message }),
    RequestedCloseBackupDialog: ($) => $.evolve({ dialog: closed, problem: null })
  },
  view: (h, model) => {
    const { dialog } = model
    const current = h.props.providers.length
    const importing = h.isRunning(ImportProviders)
    return h.div.class("topbar__backup").children(
      ExportDialog(h, { key: "export", props: { providers: h.props.providers } }),
      h.button.class("button button--plain")
        .attrs({ type: "button", title: "Replace your providers with a file you exported" })
        .disabled(dialog._tag === "Reading" || importing)
        .on("click", ProviderBackupMessage.ClickedImport())
        .children(dialog._tag === "Reading" ? "Reading…" : "Import"),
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
                    parts.title(h.h2).children("Replace your providers?"),
                    parts.description(h.p.class("muted")).children(
                      current === 0
                        ? `The ${count(providers.length, "provider")} in ${name} become your list.`
                        : `This replaces your ${count(current, "provider")} with the ${providers.length} in ${name}. ` +
                          "Export first to keep a copy of the current list."
                    ),
                    model.problem !== null && h.p.class("form__problem").attr("role", "alert").children(model.problem),
                    h.div.class("form__actions").children(
                      parts.initialFocus(parts.close(h.button.class("button button--quiet"))).children("Cancel"),
                      h.button.class("button")
                        .disabled(importing)
                        .on("click", ProviderBackupMessage.ClickedConfirmImport())
                        .children(importing ? "Replacing…" : "Replace")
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
