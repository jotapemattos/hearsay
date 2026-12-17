import { Schema } from "effect"
import { Route } from "effect/ui"

// The web app's screens, plus the add and edit form, which the web shows as
// a dialog. A terminal has no address bar: the first screen comes from the
// command line, and one the routes don't parse starts at the dashboard.
export const AppRoute = Route.union({
  Dashboard: Route.make("/"),
  NewProvider: Route.make("/new"),
  EditProvider: Route.make("/providers/:id/edit", { params: { id: Schema.String } }),
  Provider: Route.make("/providers/:id", { params: { id: Schema.String } })
})
export type AppRoute = typeof AppRoute.Type
