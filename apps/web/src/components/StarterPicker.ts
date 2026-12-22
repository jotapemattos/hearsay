import { ProvidersTag } from "@hearsay/core/domain/Provider"
import { count, host } from "@hearsay/core/format"
import { ProviderStore } from "@hearsay/core/providers/services/ProviderStore"
import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button, Checkbox, Field, Form, Input } from "effect/ui/kit"
import { TickIcon } from "./ExportDialog.ts"
import { starterProviders } from "./starters.ts"

export const StarterPickerMessage = UiSchema.TaggedEnum({
  ToggledStarter: { id: Schema.String, picked: Schema.Boolean },
  UpdatedGroupInput: { group: Schema.String },
  SubmittedStarters: {},
  SucceededAddStarters: {},
  FailedAddStarters: { message: Schema.String }
})

// Saves the picked starter providers, under `group` if one was named. One that's
// already saved stays as it is: another tab may have added and edited it. They go
// in one write, so a failure adds none of them and the page is still there to
// say why.
export class AddStarterProviders extends Command.Service<AddStarterProviders>()(
  "providers/AddStarterProviders",
  {
    args: { ids: Schema.Array(Schema.String), group: Schema.String },
    success: StarterPickerMessage,
    invalidates: () => [ProvidersTag]
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const store = yield* ProviderStore
      return ({ group, ids }) =>
        store.list.pipe(
          Effect.flatMap((saved) =>
            store.replaceAll([
              ...saved,
              ...starterProviders.flatMap((provider) =>
                !ids.includes(provider.id) || saved.some(({ id }) => id === provider.id)
                  ? []
                  : [group.trim() === "" ? provider : { ...provider, group: group.trim() }]
              )
            ])
          ),
          Effect.match({
            onSuccess: () => StarterPickerMessage.SucceededAddStarters(),
            onFailure: (error) => StarterPickerMessage.FailedAddStarters({ message: error.message })
          })
        )
    })
  )
}

// The starters as a form on the first-run page: which to add, an optional
// group for them, and one button that adds them.
export const StarterPicker = Html.component({
  name: "StarterPicker",
  model: Schema.Struct({
    // The ids of the picked starters.
    picked: Schema.Array(Schema.String),
    // The group they go in, or "" for none.
    group: Schema.String,
    problem: Schema.NullOr(Schema.String)
  }),
  message: StarterPickerMessage
}).make({
  // All begin ticked, as Export does: one press adds them.
  init: () => ({ picked: starterProviders.map(({ id }) => id), group: "", problem: null }),
  update: {
    ToggledStarter: ($, { id, picked }) =>
      $.evolve({
        picked: picked ? [...$.model.picked, id] : $.model.picked.filter((other) => other !== id),
        problem: null
      }),
    UpdatedGroupInput: ($, { group }) => $.evolve({ group }),
    SubmittedStarters: ($) =>
      $.model.picked.length === 0
        ? $.model
        : $.evolve({ problem: null }).run(AddStarterProviders.make({ ids: $.model.picked, group: $.model.group })),
    // The list refetches by itself, and this page leaves with it.
    SucceededAddStarters: ($) => $.model,
    FailedAddStarters: ($, { message }) => $.evolve({ problem: message })
  },
  view: (h, model) => {
    const adding = h.isRunning(AddStarterProviders)
    const picked = model.picked.length

    return Form(h, {
      onEmit: { Submitted: () => StarterPickerMessage.SubmittedStarters() },
      view: (form) =>
        form.root(h.form.class("starters").attr("aria-labelledby", h.id("title"))).children(
          h.h2.class("choice__title").attr("id", h.id("title")).children("Start with these"),
          h.ul.class("starters__list").children(
            starterProviders.map((provider) => {
              const ids = { name: h.id("name", provider.id), page: h.id("page", provider.id) }
              return h.li.key(provider.id).children(
                // A checkbox named by the text beside it, with the row as
                // its label, as in the export dialog.
                h.label.class("starters__row").children(
                  Checkbox(h, {
                    key: provider.id,
                    props: { checked: model.picked.includes(provider.id), disabled: adding },
                    onEmit: {
                      Toggled: ({ checked }) => StarterPickerMessage.ToggledStarter({ id: provider.id, picked: checked })
                    },
                    view: (checkbox) =>
                      checkbox.root(
                        h.button.class("check").attrs({ "aria-labelledby": ids.name, "aria-describedby": ids.page })
                      ).children(checkbox.indicator(h.span.class("check__mark")).children(TickIcon(h)))
                  }),
                  h.span.class("starters__name").attr("id", ids.name).children(provider.name),
                  h.span.class("starters__page").attr("id", ids.page).children(host(provider.statusUrl))
                )
              )
            })
          ),
          Field(h, {
            view: (field) =>
              field.root(h.div.class("field", "starters__group")).children(
                h.div.class("field__top").children(
                  field.label(h.label).children("Group"),
                  h.span.class("field__aside").children("optional")
                ),
                Input(h, {
                  element: field.control(h.input),
                  props: { value: model.group, disabled: adding },
                  onUpdate: ({ value }) => StarterPickerMessage.UpdatedGroupInput({ group: value })
                }).attrs({ name: "group", type: "text", autocomplete: "off", maxlength: "40", placeholder: "work" })
              )
          }),
          model.problem !== null && h.p.class("form__problem").attr("role", "alert").children(model.problem),
          Button(h, { props: { type: "submit", disabled: picked === 0 || adding } })
            .class("button", "starters__add")
            .children(adding ? "Adding…" : picked === 0 ? "Pick at least one" : `Add ${count(picked, "provider")}`)
        )
    })
  }
})
