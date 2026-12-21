import type { Provider } from "#domain/Provider"
import { assert, describe, it } from "@effect/vitest"
import { defaultImportMode, importCountsLabel, planImport } from "./ImportPlan.ts"

const provider = (id: string, name = id, group = "work"): Provider => ({
  id,
  name,
  group,
  kind: "statuspage",
  statusUrl: `https://status.${id}.example`
})

const github = provider("github", "GitHub")
const npm = provider("npm")
const vercel = provider("vercel")
const fly = provider("fly-io", "Fly.io", "side projects")
const list = [github, npm, vercel]

describe("planImport", () => {
  it("adds new providers after the saved ones", () => {
    const plan = planImport(list, [fly], "add")
    assert.deepStrictEqual(plan.providers, [github, npm, vercel, fly])
    assert.deepStrictEqual(plan, { mode: "add", providers: [github, npm, vercel, fly], added: 1, updated: 0, removed: 0, kept: 3 })
  })

  it("lets the file's copy win for an id the list already has, in the saved order", () => {
    const renamed = { ...npm, name: "npm registry" }
    const plan = planImport(list, [renamed, fly], "add")
    assert.deepStrictEqual(plan.providers, [github, renamed, vercel, fly])
    assert.strictEqual(plan.updated, 1)
    assert.strictEqual(plan.added, 1)
    assert.strictEqual(plan.kept, 2)
  })

  it("removes nothing on an add, even when the file is a subset of one", () => {
    const plan = planImport(list, [npm], "add")
    assert.deepStrictEqual(plan.providers, list)
    assert.strictEqual(plan.removed, 0)
    assert.strictEqual(plan.updated, 0)
    assert.strictEqual(plan.kept, 3)
  })

  it("counts a provider the file says the same thing about as kept, not updated", () => {
    const plan = planImport(list, [{ ...npm, name: "npm registry" }, github], "add")
    assert.strictEqual(plan.updated, 1)
    assert.strictEqual(plan.kept, 2)
  })

  it("replaces the list with the file, order and all", () => {
    const plan = planImport(list, [fly, github], "replace")
    assert.deepStrictEqual(plan.providers, [fly, github])
    assert.deepStrictEqual(
      { added: plan.added, updated: plan.updated, removed: plan.removed, kept: plan.kept },
      { added: 1, updated: 0, removed: 2, kept: 0 }
    )
  })

  it("imports into an empty list either way", () => {
    for (const mode of ["add", "replace"] as const) {
      const plan = planImport([], [github, fly], mode)
      assert.deepStrictEqual(plan.providers, [github, fly])
      assert.strictEqual(plan.added, 2)
      assert.strictEqual(plan.updated, 0)
    }
  })
})

describe("defaultImportMode", () => {
  it("adds a file smaller than the list, and replaces otherwise", () => {
    assert.strictEqual(defaultImportMode(list, [fly]), "add")
    assert.strictEqual(defaultImportMode(list, list), "replace")
    assert.strictEqual(defaultImportMode(list, [...list, fly]), "replace")
    assert.strictEqual(defaultImportMode([], [fly]), "replace")
  })
})

describe("importCountsLabel", () => {
  it("leaves out the counts that are zero", () => {
    assert.strictEqual(importCountsLabel(planImport(list, [fly], "add")), "1 new · 3 kept")
    assert.strictEqual(
      importCountsLabel(planImport(list, [{ ...npm, name: "npm registry" }, fly], "add")),
      "1 new · 1 updated · 2 kept"
    )
    assert.strictEqual(importCountsLabel(planImport(list, [{ ...npm, name: "npm registry" }], "replace")), "1 updated · 2 removed")
    assert.strictEqual(importCountsLabel(planImport([], [fly], "replace")), "1 new")
    assert.strictEqual(importCountsLabel(planImport(list, list, "replace")), "no change")
  })
})
