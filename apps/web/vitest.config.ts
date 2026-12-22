import { defineConfig } from "vitest/config"

// Tests sit next to what they test, as `*.test.ts`. No DOM: Effect UI's
// `TestHost` renders to its own tree.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // Without this an imported stylesheet is empty, even as `?raw`.
    css: true
  }
})
