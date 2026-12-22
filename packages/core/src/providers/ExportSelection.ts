import { Array } from "effect"
import type { Provider } from "#domain/Provider"

// Which providers go into an export: a set of ids, picked per provider, per
// folder or all at once. Pure, so the dialog's view and its tests share it.

export interface Folder {
  // Undefined for the providers filed under no group.
  readonly group: string | undefined
  readonly providers: ReadonlyArray<Provider>
}

// The list filed by group, folders in the order their first provider
// appears, as the dashboard's folder chips are.
export const foldersOf = (providers: ReadonlyArray<Provider>): ReadonlyArray<Folder> =>
  Array.dedupe(providers.map(({ group }) => group || undefined)).map((group) => ({
    group,
    providers: providers.filter((provider) => (provider.group || undefined) === group)
  }))

// How much of a set of providers is picked: a checkbox's ticked, mixed or
// clear. An empty set counts as none.
export type Coverage = "all" | "some" | "none"

export const coverageOf = (providers: ReadonlyArray<Provider>, selected: ReadonlyArray<string>): Coverage => {
  const picked = providers.filter(({ id }) => selected.includes(id)).length
  return picked === 0 ? "none" : picked === providers.length ? "all" : "some"
}

// Picks or drops every one of `providers`, leaving the rest as they were.
export const setPicked = (
  selected: ReadonlyArray<string>,
  providers: ReadonlyArray<Provider>,
  picked: boolean
): ReadonlyArray<string> => {
  const ids = providers.map(({ id }) => id)
  return picked ? Array.union(selected, ids) : Array.difference(selected, ids)
}

// The picked providers, in the list's own order. Ids that are no longer on
// the list pick nothing.
export const pickedOf = (providers: ReadonlyArray<Provider>, selected: ReadonlyArray<string>): ReadonlyArray<Provider> =>
  providers.filter(({ id }) => selected.includes(id))
