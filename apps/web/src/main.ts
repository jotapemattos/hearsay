import { Effect, Layer } from "effect"
import { KeyValueStore } from "effect/persistence"
import { FetchHttpClient } from "effect/http"
import { Router } from "effect/ui"
import { BrowserHost, BrowserRouter } from "effect/ui/html"
import { App } from "./App.ts"
import { AppRoute } from "./routes.ts"

// The entry module provides only platform Layers: the browser Router, the
// browser's fetch as the `HttpClient` and `localStorage` as the
// `KeyValueStore`. Domain Layers are provided by the
// components that own them. `Layer.suspend` reads `document` when the Layer
// is built.
export const Main = Layer.suspend(() =>
  BrowserHost.mount(App, Router.props(AppRoute), document.getElementById("app")!)
).pipe(Layer.provide([
  BrowserRouter.layer({ routes: AppRoute }),
  FetchHttpClient.layer,
  KeyValueStore.layerStorage(() => localStorage)
]))

Layer.launch(Main).pipe(Effect.runFork)
