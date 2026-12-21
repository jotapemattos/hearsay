// What the footer says about hearsay itself, in one place so it's easy to
// change. `sourceUrl` stays null while the repository is private; set it to
// the repository's URL and the footer links to it.
export interface Site {
  readonly author: string
  readonly year: number
  readonly licence: string
  readonly tuiPackage: string
  readonly tuiRuntime: string
  readonly npmUrl: string
  readonly effectUrl: string
  readonly sourceUrl: string | null
}

export const site: Site = {
  author: "João Pedro Mattos",
  year: 2026,
  licence: "MIT",
  tuiPackage: "@jotapemattos/hearsay",
  tuiRuntime: "Bun 1.3.13 or newer",
  npmUrl: "https://www.npmjs.com/package/@jotapemattos/hearsay",
  effectUrl: "https://effect.website",
  sourceUrl: null
}

export const installCommand = `bunx ${site.tuiPackage}`
