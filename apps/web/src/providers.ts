import type { Provider } from "#domain/Provider"

// The providers shown until they can be managed in the app (milestone 4).
export const defaultProviders: ReadonlyArray<Provider> = [
  {
    id: "github",
    name: "GitHub",
    group: "work",
    kind: "statuspage",
    statusUrl: "https://www.githubstatus.com"
  }
]
