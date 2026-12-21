import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Story } from "effect/ui/testing"
import { installCommand } from "../site.ts"
import { ClearCopyInstall, CopyInstall, Footer, FooterMessage } from "./Footer.ts"

describe("Footer", () => {
  it.effect("copies the install line, says so, then goes back to Copy", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(Footer, { providers: [] })
      s.send(FooterMessage.ClickedCopyInstall())
        .expectExact(CopyInstall.make({ text: installCommand }))
        .resolve(CopyInstall, FooterMessage.CopiedInstall())
        .expectExact(ClearCopyInstall.make({}))
      assert.strictEqual(s.model.copy, "copied")
      s.resolve(ClearCopyInstall, FooterMessage.ClearedCopyInstall())
      assert.strictEqual(s.model.copy, "idle")
    }))

  it.effect("says when the clipboard refused", () =>
    Effect.gen(function*() {
      const s = yield* Story.make(Footer, { providers: [] })
      s.send(FooterMessage.ClickedCopyInstall())
        .resolve(CopyInstall, FooterMessage.FailedCopyInstall())
        .expectExact(ClearCopyInstall.make({}))
      assert.strictEqual(s.model.copy, "failed")
      s.resolve(ClearCopyInstall, FooterMessage.ClearedCopyInstall())
    }))
})
