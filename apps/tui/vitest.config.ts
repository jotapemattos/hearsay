import { defineConfig } from "vitest/config"

// `OpenTuiPlay` runs on `TestHost` without OpenTUI's native library, so the
// tests run on any Node, without FFI.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"]
  }
})
