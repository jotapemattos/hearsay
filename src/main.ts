import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { BrowserHost } from "effect/ui/html"
import { App } from "./App.ts"

// The entry module provides only platform Layers: here the browser's fetch
// as the `HttpClient`. Domain Layers are provided by the components that
// need them. `Layer.suspend` reads `document` when the Layer is built.
export const Main = Layer.suspend(() =>
  BrowserHost.mount(App, {}, document.getElementById("app")!)
).pipe(Layer.provide(FetchHttpClient.layer))

Layer.launch(Main).pipe(Effect.runFork)
