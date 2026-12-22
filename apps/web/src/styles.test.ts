import { assert, describe, it } from "@effect/vitest"
import styles from "./styles.css?raw"

// `TestHost` has no layout, so this only holds the rule in place: how wide an
// icon ends up is checked in a browser.
describe("styles.css", () => {
  it("keeps a button's icon at its size when the button is short of room", () => {
    assert.match(styles, /\n\.button svg \{\n  flex-shrink: 0;\n\}/)
  })
})
