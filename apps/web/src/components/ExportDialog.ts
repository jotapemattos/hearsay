import { kindNames, Provider } from "@hearsay/core/domain/Provider"
import { encodeProviderList } from "@hearsay/core/domain/ProviderList"
import { count, host } from "@hearsay/core/format"
import { type Coverage, coverageOf, foldersOf, pickedOf, setPicked } from "@hearsay/core/providers/ExportSelection"
import { ProviderStore } from "@hearsay/core/providers/services/ProviderStore"
import { DateTime, Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlFiles } from "effect/ui/html"
import { Button, Checkbox, Dialog } from "effect/ui/kit"
import { FolderIcon } from "./FolderIcon.ts"

export const ExportDialogMessage = UiSchema.TaggedEnum({
  RequestedOpenExportDialog: {},
  RequestedCloseExportDialog: {},
  ToggledAllProviders: { picked: Schema.Boolean },
  ToggledFolder: { group: Schema.String, picked: Schema.Boolean },
  ToggledProvider: { id: Schema.String, picked: Schema.Boolean },
  ClickedExport: {},
  ExportedProviders: {},
  FailedExport: { message: Schema.String }
})

// The file a download is saved as, dated so backups don't overwrite each
// other in a downloads folder.
export const exportFileName = (now: DateTime.DateTime) => `hearsay-providers-${DateTime.formatIsoDateUtc(now)}.json`

// Downloads the picked providers as the same versioned document the store
// keeps. It reads the store rather than taking the providers as args, so it
// exports what's saved, not what the dialog last showed; the ids only say
// which of them.
export class ExportProviders extends Command.Service<ExportProviders>()(
  "providers/ExportProviders",
  { args: { ids: Schema.Array(Schema.String) }, success: ExportDialogMessage }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const store = yield* ProviderStore
      return ({ ids }) =>
        Effect.gen(function*() {
          const providers = pickedOf(yield* store.list, ids)
          if (providers.length === 0) {
            return ExportDialogMessage.FailedExport({ message: "None of the picked providers are saved any more." })
          }
          const json = yield* encodeProviderList(providers)
          const name = exportFileName(yield* DateTime.now)
          yield* HtmlFiles.download(new File([json], name, { type: "application/json" }))
          return ExportDialogMessage.ExportedProviders()
        }).pipe(
          Effect.catch((error) => Effect.succeed(ExportDialogMessage.FailedExport({ message: error.message })))
        )
    })
  )
}

const ticked = (coverage: Coverage) => ({ checked: coverage === "all", indeterminate: coverage === "some" })

// The Export button and the dialog that says what the file will hold and
// lets the user pick it: every provider, a folder or one at a time. Every
// opening starts with everything picked, so Export then Enter still saves
// the whole list.
export const ExportDialog = Html.component({
  name: "ExportDialog",
  props: Schema.Struct({ providers: Schema.Array(Provider) }),
  model: Schema.Struct({
    open: Schema.Boolean,
    // The ids of the picked providers.
    selected: Schema.Array(Schema.String),
    problem: Schema.NullOr(Schema.String)
  }),
  message: ExportDialogMessage
}).make({
  init: () => ({ open: false, selected: [], problem: null }),
  update: {
    RequestedOpenExportDialog: ($) =>
      $.evolve({ open: true, selected: $.props.providers.map(({ id }) => id), problem: null }),
    RequestedCloseExportDialog: ($) => $.evolve({ open: false }),
    ToggledAllProviders: ($, { picked }) =>
      $.evolve({ selected: picked ? $.props.providers.map(({ id }) => id) : [] }),
    ToggledFolder: ($, { group, picked }) =>
      $.evolve({
        selected: setPicked($.model.selected, $.props.providers.filter((provider) => provider.group === group), picked)
      }),
    ToggledProvider: ($, { id, picked }) =>
      $.evolve({ selected: setPicked($.model.selected, $.props.providers.filter((provider) => provider.id === id), picked) }),
    ClickedExport: ($) => {
      const ids = pickedOf($.props.providers, $.model.selected).map(({ id }) => id)
      return ids.length === 0 ? $.model : $.evolve({ problem: null }).run(ExportProviders.make({ ids }))
    },
    ExportedProviders: ($) => $.evolve({ open: false }),
    FailedExport: ($, { message }) => $.evolve({ problem: message })
  },
  view: (h, model) => {
    const { providers } = h.props
    const folders = foldersOf(providers)
    const picked = pickedOf(providers, model.selected).length
    const exporting = h.isRunning(ExportProviders)

    // A checkbox named by the text beside it, with its row as its label so a
    // press anywhere on the row toggles it.
    const check = (
      key: string,
      coverage: Coverage,
      ids: { readonly name: string; readonly detail: string },
      toggled: (picked: boolean) => typeof ExportDialogMessage.Type
    ) =>
      Checkbox(h, {
        key,
        props: { ...ticked(coverage), disabled: exporting },
        onEmit: { Toggled: ({ checked }) => toggled(checked) },
        view: (checkbox) =>
          checkbox.root(h.button.class("check").attrs({ "aria-labelledby": ids.name, "aria-describedby": ids.detail }))
            .children(checkbox.indicator(h.span.class("check__mark")).children(
              coverage === "some" ? DashIcon(h) : TickIcon(h)
            ))
      })

    const providerRows = (inFolder: ReadonlyArray<Provider>) =>
      h.ul.class("export__providers").children(
        inFolder.map((provider) => {
          const ids = { name: h.id("name", provider.id), detail: h.id("detail", provider.id) }
          return h.li.key(provider.id).children(
            h.label.class("export__row", "export__row--provider").children(
              check(
                `provider:${provider.id}`,
                model.selected.includes(provider.id) ? "all" : "none",
                ids,
                (on) => ExportDialogMessage.ToggledProvider({ id: provider.id, picked: on })
              ),
              h.span.class("export__text").children(
                h.span.class("export__label").attr("id", ids.name).children(provider.name),
                h.span.class("export__meta").attr("id", ids.detail).children(
                  h.span.class("export__host").attr("title", provider.statusUrl).children(
                    host(provider.statusUrl)
                  ),
                  h.span.class("export__kind").children(kindNames[provider.kind])
                )
              )
            )
          )
        })
      )

    const allIds = { name: h.id("all"), detail: h.id("all-count") }

    return Dialog(h, {
      props: { open: model.open },
      onEmit: {
        RequestedOpen: () => ExportDialogMessage.RequestedOpenExportDialog(),
        RequestedClose: () => ExportDialogMessage.RequestedCloseExportDialog(),
        Settled: () => undefined
      },
      view: (dialog) =>
        h.div.class("dialog-anchor").children(
          dialog.trigger(h.button.class("button button--plain"))
            .attrs({ title: "Choose providers to download as a JSON file" })
            .disabled(providers.length === 0)
            .children("Export"),
          dialog.portal(h.div)?.children(
            dialog.backdrop(h.div.class("backdrop")),
            dialog.viewport(h.div.class("viewport")).children(
              dialog.popup(h.div.class("popup", "popup--form", "popup--export")).children(
                h.header.class("popup__header").children(
                  h.div(
                    dialog.title(h.h2).children("Export providers"),
                    dialog.description(h.p.class("popup__lede")).children(
                      "Pick what goes in the file. It downloads as JSON you can import here or in another browser."
                    )
                  ),
                  dialog.close(h.button.class("popup__close")).attr("aria-label", "Close").children(CloseIcon(h))
                ),
                h.div.class("export__bar").children(
                  h.label.class("export__row", "export__row--all").children(
                    check("all", coverageOf(providers, model.selected), allIds, (on) =>
                      ExportDialogMessage.ToggledAllProviders({ picked: on })),
                    h.span.class("export__label").attr("id", allIds.name).children("All providers")
                  ),
                  h.p.class("export__count").attrs({ id: allIds.detail, role: "status" }).children(
                    `${picked} of ${count(providers.length, "provider")}`
                  )
                ),
                h.div.class("export__list").children(
                  folders.map(({ group, providers: inFolder }) => {
                    // Providers under no group have no folder row to pick them by.
                    if (group === undefined) {
                      return h.section.key("").class("export__folder", "export__folder--loose").children(
                        providerRows(inFolder)
                      )
                    }
                    const folderIds = { name: h.id("folder", group), detail: h.id("folder-count", group) }
                    const coverage = coverageOf(inFolder, model.selected)
                    return h.section.key(group).class("export__folder").attr("aria-labelledby", folderIds.name).children(
                      h.label.class("export__row", "export__row--folder").children(
                        check(`folder:${group}`, coverage, folderIds, (on) =>
                          ExportDialogMessage.ToggledFolder({ group, picked: on })),
                        FolderIcon(h, coverage !== "none"),
                        h.span.class("export__label").attrs({ id: folderIds.name, title: group }).children(group),
                        h.span.class("export__tally").attr("id", folderIds.detail).children(
                          `${pickedOf(inFolder, model.selected).length} of ${inFolder.length}`
                        )
                      ),
                      providerRows(inFolder)
                    )
                  })
                ),
                h.footer.class("popup__footer").children(
                  model.problem !== null
                    ? h.p.class("form__problem").attr("role", "alert").children(model.problem)
                    : h.p.class("field__hint").children(picked === 0 ? "Pick at least one provider to export." : ""),
                  h.div.class("form__actions").children(
                    Button(h, { element: dialog.close(h.button.class("button button--plain")) }).children("Cancel"),
                    dialog.initialFocus(
                      h.button.class("button", "export__confirm").attr("type", "button")
                        .disabled(picked === 0 || exporting)
                        .on("click", ExportDialogMessage.ClickedExport())
                    ).children(
                      exporting ? "Exporting…" : picked === 0 ? "Export" : `Export ${count(picked, "provider")}`
                    )
                  )
                )
              )
            )
          )
        )
    })
  }
})

export const TickIcon = <M>(h: Html.H<M>) =>
  h.svg.attrs({ width: "12", height: "12", viewBox: "0 0 12 12", "aria-hidden": "true" }).children(
    h.path.attrs({
      d: "M2.25 6.25l2.5 2.5 5-5.5",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.8",
      "stroke-linecap": "square"
    })
  )

const DashIcon = <M>(h: Html.H<M>) =>
  h.svg.attrs({ width: "12", height: "12", viewBox: "0 0 12 12", "aria-hidden": "true" }).children(
    h.path.attrs({ d: "M2.5 6h7", stroke: "currentColor", "stroke-width": "1.8" })
  )

const CloseIcon = <M>(h: Html.H<M>) =>
  h.svg.attrs({ width: "20", height: "20", viewBox: "0 0 20 20", "aria-hidden": "true" }).children(
    h.path.attrs({ d: "M5 5l10 10M15 5L5 15", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round" })
  )
