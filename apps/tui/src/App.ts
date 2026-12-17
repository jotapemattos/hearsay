import { OpenTui, OpenTuiCommand, OpenTuiSubscription } from "@effect/ui-opentui"
import { Dataset } from "@hearsay/core/datasets/Dataset"
import { workspaceLayer } from "@hearsay/core/workspace"
import { Layer, Schema } from "effect"
import { Command, Component, Router, RouterStack, UiSchema } from "effect/ui"
import { AppRoute } from "./routes.ts"
import { AddDefaultProviders, DashboardScreen, RemoveProvider } from "./screens/DashboardScreen.ts"
import { ProviderFormScreen, SaveProvider } from "./screens/ProviderFormScreen.ts"
import { ProviderScreen } from "./screens/ProviderScreen.ts"

const AppNavigation = Router.navigable(AppRoute)

export const AppMessage = UiSchema.TaggedEnum({
  Navigated: { navigation: RouterStack.Navigation(AppRoute) },
  RequestedBack: {},
  RequestedQuit: {}
})

// The root holds the screens up to the current one. A navigation comes in
// through `RouterStack.subscription` and `RouterStack.follow` applies it.
// Covered screens stay mounted but hidden, so Back lands on the dashboard
// with its selection, and every poll stream keeps running underneath.
export const AppProps = Schema.Struct({ stack: RouterStack.Stack(AppRoute), dataset: Dataset })
export type AppProps = typeof AppProps.Type

const AppNoDeps = OpenTui.component({
  name: "App",
  props: AppProps,
  model: RouterStack.Stack(AppRoute),
  message: AppMessage
}).make({
  init: ($) => $.props.stack,
  update: {
    Navigated: ($, { navigation }) => $.set(RouterStack.follow(AppRoute, $.model, navigation)),
    // Esc goes back a screen. A screen opened from the command line has no
    // screen under it, so it goes to the dashboard; the dashboard quits. The
    // form hears Esc itself, since the field it's typing in takes keys.
    RequestedBack: ($) =>
      $.run(
        $.model.length > 1
          ? Router.Back.make().pipe(Command.asNoop)
          : $.model[0].route._tag === "Dashboard"
          ? OpenTuiCommand.quit()
          : AppNavigation.Dashboard.replace().pipe(Command.asNoop)
      ),
    RequestedQuit: ($) => $.run(OpenTuiCommand.quit())
  },
  subscriptions: ({ model }) => [
    RouterStack.subscription(AppRoute, model, (navigation) => AppMessage.Navigated({ navigation })),
    OpenTuiSubscription.shortcuts([
      { key: "escape", message: AppMessage.RequestedBack() },
      { key: "q", message: AppMessage.RequestedQuit() }
    ])
  ],
  view: (h, stack) =>
    h.box.style({ flexGrow: 1 }).children(RouterStack.Screens(h, {
      entries: stack,
      screen: (s, { route }, covered) =>
        s.el("box").prop("visible", !covered).prop("flexGrow", 1).children(
          AppRoute.match(route, {
            Dashboard: () => DashboardScreen(s, { key: "dashboard", props: { active: !covered } }),
            Provider: ({ params }) =>
              ProviderScreen(s, { key: `provider-${params.id}`, props: { id: params.id, active: !covered } }),
            NewProvider: () => ProviderFormScreen(s, { key: "new-provider", props: { id: null } }),
            EditProvider: ({ params }) => ProviderFormScreen(s, { key: `edit-${params.id}`, props: params })
          })
        )
    }))
})

// The same shared services and queries as the web app, built once from the
// dataset the command line picked, with this host's own Commands on top.
export const App = AppNoDeps.pipe(
  Component.provide((props: AppProps) =>
    Layer.mergeAll(AddDefaultProviders.layer, SaveProvider.layer, RemoveProvider.layer).pipe(
      Layer.provideMerge(workspaceLayer(props.dataset))
    )
  )
)
