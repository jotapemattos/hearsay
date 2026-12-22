// What the footer says about hearsay itself, in one place so it's easy to
// change. `repoUrl` turns on the footer's links to the source and to the
// release binaries together; null hides both, for a repository visitors
// can't open.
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
  repoUrl: "https://github.com/jotapemattos/hearsay"
}

export const installCommand = `bunx ${site.tuiPackage}`

// The newest GitHub Release, which carries standalone binaries for macOS,
// Linux and Windows with Bun built in.
export const releasesUrl = (repoUrl: string): string => `${repoUrl}/releases/latest`
