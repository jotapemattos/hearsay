import { assert, describe, it } from "@effect/vitest"
import { UnreadableStatusPage } from "#domain/Provider"
import { fieldLabels, statusUrlProblem } from "./ProviderForm.ts"

describe("status page wording", () => {
  it("names every platform in the hint", () => {
    assert.strictEqual(
      fieldLabels.statusUrl.hint,
      "Works with status pages hosted on Atlassian Statuspage, incident.io, OpenStatus, Better Stack, Instatus, " +
        "Cachet, and Statuspal."
    )
  })

  // The refusal replaces the hint under the field, so it can't lean on it.
  it("says what it reads when it refuses a page", () => {
    assert.strictEqual(
      statusUrlProblem(new UnreadableStatusPage({ url: "https://status.openbot.run" })),
      "hearsay can't read this page. It only reads status pages hosted on Atlassian Statuspage, incident.io, " +
        "OpenStatus, Better Stack, Instatus, Cachet, or Statuspal."
    )
  })
})
