// What the footer says about hearsay itself, in one place so it's easy to
// change. `repoUrl` stays null while the repository is private: a visitor
// would get a 404. Set it to the repository's URL once it's public, and the
// footer links to the source and to the release binaries together.
export interface Site {
  readonly author: string
  readonly year: number
  readonly licence: string
  readonly tuiPackage: string
  readonly tuiRuntime: string
  readonly npmUrl: string
  readonly effectUrl: string
  readonly repoUrl: string | null
}

export const site: Site = {
  author: "João Pedro Mattos",
  year: 2026,
  licence: "MIT",
  tuiPackage: "@jotapemattos/hearsay",
  tuiRuntime: "Bun 1.3.13 or newer",
  npmUrl: "https://www.npmjs.com/package/@jotapemattos/hearsay",
  effectUrl: "https://effect.website",
  repoUrl: null
}

export const installCommand = `bunx ${site.tuiPackage}`

// The newest GitHub Release, which carries standalone binaries for macOS,
// Linux and Windows with Bun built in.
export const releasesUrl = (repoUrl: string): string => `${repoUrl}/releases/latest`
