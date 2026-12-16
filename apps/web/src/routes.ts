import { Schema } from "effect"
import { Route } from "effect/ui"

// Pages build links from these and `App` imports the pages, so the routes
// live in their own module. Build URLs with `href`, never by hand.
export const AppRoute = Route.union({
  Index: Route.make("/"),
  Provider: Route.make("/providers/:id", { params: { id: Schema.String } }),
  NotFound: Route.make("/*")
})
export type AppRoute = typeof AppRoute.Type
