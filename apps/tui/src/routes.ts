import { Schema } from "effect"
import { Route } from "effect/ui"

// The same screens as the web app. A terminal has no address bar: the first
// one comes from the command line, and one the routes don't parse starts at
// the dashboard.
export const AppRoute = Route.union({
  Dashboard: Route.make("/"),
  Provider: Route.make("/providers/:id", { params: { id: Schema.String } })
})
export type AppRoute = typeof AppRoute.Type
