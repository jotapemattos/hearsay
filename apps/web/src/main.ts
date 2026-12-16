import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { Router } from "effect/ui"
import { BrowserHost, BrowserRouter } from "effect/ui/html"
import { App } from "./App.ts"
import { AppRoute } from "./routes.ts"

// The entry module provides only platform Layers: the browser Router and
// the browser's fetch as the `HttpClient`. Domain Layers are provided by the
// components that own them. `Layer.suspend` reads `document` when the Layer
// is built.
export const Main = Layer.suspend(() =>
  BrowserHost.mount(App, Router.props(AppRoute), document.getElementById("app")!)
).pipe(Layer.provide([BrowserRouter.layer({ routes: AppRoute }), FetchHttpClient.layer]))

Layer.launch(Main).pipe(Effect.runFork)
