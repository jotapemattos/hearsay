import { Provider, ProvidersTag } from "@hearsay/core/domain/Provider"
import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AlertDialog } from "effect/ui/kit"
import { ProviderStore } from "@hearsay/core/providers/services/ProviderStore"

export const RemoveProviderDialogMessage = UiSchema.TaggedEnum({
  RequestedOpenRemoveDialog: {},
  RequestedCloseRemoveDialog: {},
  ClickedConfirmRemove: {},
  SucceededRemoveProvider: {},
  FailedRemoveProvider: { message: Schema.String }
})

export const RemoveProviderDialogEvents = UiSchema.TaggedEnum({
  Removed: { id: Schema.String }
})

// Takes a provider off the list. Its samples stay in `Timelines` under its
// URLs, so adding it back continues where it stopped.
export class RemoveProvider extends Command.Service<RemoveProvider>()(
  "providers/RemoveProvider",
  {
    args: { id: Schema.String },
    success: RemoveProviderDialogMessage,
    invalidates: () => [ProvidersTag]
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const store = yield* ProviderStore
      return ({ id }) =>
        store.remove(id).pipe(
          Effect.match({
            onSuccess: () => RemoveProviderDialogMessage.SucceededRemoveProvider(),
            onFailure: (error) => RemoveProviderDialogMessage.FailedRemoveProvider({ message: error.message })
          })
        )
    })
  )
}

// Asks before removing, with its own trigger. An alert dialog: it has to be
// answered, a press outside doesn't close it, and focus starts on Cancel.
export const RemoveProviderDialog = Html.component({
  name: "RemoveProviderDialog",
  props: Schema.Struct({ provider: Provider }),
  model: Schema.Struct({ open: Schema.Boolean, problem: Schema.NullOr(Schema.String) }),
  message: RemoveProviderDialogMessage,
  events: RemoveProviderDialogEvents
}).make({
  init: () => ({ open: false, problem: null }),
  update: {
    RequestedOpenRemoveDialog: ($) => $.evolve({ open: true, problem: null }),
    RequestedCloseRemoveDialog: ($) => $.evolve({ open: false }),
    ClickedConfirmRemove: ($) => $.run(RemoveProvider.make({ id: $.props.provider.id })),
    SucceededRemoveProvider: ($) =>
      $.evolve({ open: false }).emit(RemoveProviderDialogEvents.Removed({ id: $.props.provider.id })),
    FailedRemoveProvider: ($, { message }) => $.evolve({ problem: message })
  },
  view: (h, model) => {
    const removing = h.isRunning(RemoveProvider)
    return AlertDialog(h, {
      props: { open: model.open },
      onEmit: {
        RequestedOpen: () => RemoveProviderDialogMessage.RequestedOpenRemoveDialog(),
        RequestedClose: () => RemoveProviderDialogMessage.RequestedCloseRemoveDialog(),
        Settled: () => undefined
      },
      view: (dialog) =>
        h.div.class("dialog-anchor").children(
          dialog.trigger(h.button.class("button button--quiet button--danger")).children("Remove"),
          dialog.portal(h.div)?.children(
            dialog.backdrop(h.div.class("backdrop")),
            dialog.viewport(h.div.class("viewport")).children(
              dialog.popup(h.div.class("popup popup--small")).children(
                dialog.title(h.h2).children(`Remove ${h.props.provider.name}?`),
                dialog.description(h.p.class("muted")).children(
                  "It stops being polled and leaves the dashboard. You can add it again later."
                ),
                model.problem !== null && h.p.class("form__problem").attr("role", "alert").children(model.problem),
                h.div.class("form__actions").children(
                  dialog.initialFocus(dialog.close(h.button.class("button button--quiet"))).children("Cancel"),
                  h.button.class("button button--danger-solid")
                    .disabled(removing)
                    .on("click", RemoveProviderDialogMessage.ClickedConfirmRemove())
                    .children(removing ? "Removing…" : "Remove")
                )
              )
            )
          )
        )
    })
  }
})
