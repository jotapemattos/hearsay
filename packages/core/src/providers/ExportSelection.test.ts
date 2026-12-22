import type { Provider } from "#domain/Provider"
import { assert, describe, it } from "@effect/vitest"
import { worstCaseProviders } from "../datasets/worstCase.ts"
import { coverageOf, foldersOf, pickedOf, setPicked } from "./ExportSelection.ts"

const provider = (id: string, group: string): Provider => ({
  id,
  name: id,
  group,
  kind: "statuspage",
  statusUrl: `https://status.${id}.example`
})
const github = provider("github", "work")
const fly = provider("fly-io", "side projects")
const vercel = provider("vercel", "work")
const list = [github, fly, vercel]

describe("foldersOf", () => {
  it("files providers by group, folders in the order they first appear", () => {
    assert.deepStrictEqual(foldersOf(list), [
      { group: "work", providers: [github, vercel] },
      { group: "side projects", providers: [fly] }
    ])
    assert.deepStrictEqual(foldersOf([]), [])
  })

  it("files the providers under no group together, with no name", () => {
    const { group: _, ...ungrouped } = fly
    assert.deepStrictEqual(foldersOf([ungrouped, github]), [
      { group: undefined, providers: [ungrouped] },
      { group: "work", providers: [github] }
    ])
  })

  it("keeps every provider of the worst case, long, CJK and emoji names included", () => {
    const folders = foldersOf(worstCaseProviders)
    assert.deepStrictEqual(folders.flatMap(({ providers }) => providers).length, worstCaseProviders.length)
    assert.strictEqual(folders.length, 3)
  })
})

describe("coverageOf", () => {
  it("is all, some or none of a set, and none for an empty one", () => {
    assert.strictEqual(coverageOf(list, ["github", "fly-io", "vercel"]), "all")
    assert.strictEqual(coverageOf(list, ["fly-io"]), "some")
    assert.strictEqual(coverageOf(list, []), "none")
    assert.strictEqual(coverageOf([], ["github"]), "none")
  })

  it("ignores picked ids that aren't in the set", () => {
    assert.strictEqual(coverageOf([github, vercel], ["github", "vercel", "fly-io"]), "all")
    assert.strictEqual(coverageOf([github, vercel], ["fly-io"]), "none")
  })
})

describe("setPicked", () => {
  it("picks a whole folder without touching the others", () => {
    const work = [github, vercel]
    assert.deepStrictEqual(setPicked(["fly-io"], work, true), ["fly-io", "github", "vercel"])
    assert.deepStrictEqual(setPicked(["github", "fly-io"], work, true), ["github", "fly-io", "vercel"])
  })

  it("drops a whole folder or one provider", () => {
    assert.deepStrictEqual(setPicked(["github", "fly-io", "vercel"], [github, vercel], false), ["fly-io"])
    assert.deepStrictEqual(setPicked(["github", "fly-io"], [fly], false), ["github"])
    assert.deepStrictEqual(setPicked([], [fly], false), [])
  })

  it("takes a partly picked folder to all when ticked again", () => {
    const work = [github, vercel]
    const partly = ["github"]
    assert.strictEqual(coverageOf(work, partly), "some")
    assert.strictEqual(coverageOf(work, setPicked(partly, work, true)), "all")
  })
})

describe("pickedOf", () => {
  it("keeps the list's order, whatever order they were picked in", () => {
    assert.deepStrictEqual(pickedOf(list, ["vercel", "github"]), [github, vercel])
  })

  it("drops ids that left the list", () => {
    assert.deepStrictEqual(pickedOf(list, ["gone", "fly-io"]), [fly])
    assert.deepStrictEqual(pickedOf(list, []), [])
  })
})
