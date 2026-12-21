import type { Provider } from "#domain/Provider"
import { Schema } from "effect"

// How an imported file meets the saved list: added to it, or taking its
// place. Both write a file in the same versioned format; an add keeps the
// providers the file doesn't mention.
export const ImportMode = Schema.Literals(["add", "replace"])
export type ImportMode = typeof ImportMode.Type

// What an import would do, and the list it would leave: the counts the
// dialog shows, and the exact list the store is written with.
export interface ImportPlan {
  readonly mode: ImportMode
  readonly providers: ReadonlyArray<Provider>
  /** In the file, not in the list. */
  readonly added: number
  /** In both, and different: the file's copy replaces the saved one. */
  readonly updated: number
  /** On the list, not in the file: gone on a replace, kept on an add. */
  readonly removed: number
  /** On the list, untouched by the file: only an add has any. */
  readonly kept: number
}

const idsOf = (providers: ReadonlyArray<Provider>) => providers.map(({ id }) => id)

// Whether the file says the same thing about a provider as the list does.
const unchanged = (saved: Provider, filed: Provider) =>
  saved.name === filed.name &&
  saved.group === filed.group &&
  saved.kind === filed.kind &&
  saved.statusUrl === filed.statusUrl &&
  saved.probeUrl === filed.probeUrl

// Adding merges by id: the file's copy wins for an id it shares with the
// list, new ids go after the saved ones, and the saved order stands.
export const planImport = (
  current: ReadonlyArray<Provider>,
  incoming: ReadonlyArray<Provider>,
  mode: ImportMode
): ImportPlan => {
  const currentIds = idsOf(current)
  const incomingIds = idsOf(incoming)
  const added = incomingIds.filter((id) => !currentIds.includes(id)).length
  const updated = incoming.filter((filed) =>
    current.some((saved) => saved.id === filed.id && !unchanged(saved, filed))
  ).length
  return {
    mode,
    providers: mode === "replace"
      ? incoming
      : [
        ...current.map((provider) => incoming.find(({ id }) => id === provider.id) ?? provider),
        ...incoming.filter(({ id }) => !currentIds.includes(id))
      ],
    added,
    updated,
    removed: mode === "replace" ? currentIds.filter((id) => !incomingIds.includes(id)).length : 0,
    kept: mode === "replace" ? 0 : current.length - updated
  }
}

// A file with fewer providers than the list is most likely a selection,
// not a backup: adding keeps the rest. Anything else takes the file whole,
// as an import always did.
export const defaultImportMode = (current: ReadonlyArray<Provider>, incoming: ReadonlyArray<Provider>): ImportMode =>
  incoming.length < current.length ? "add" : "replace"

// The counts as one scannable line, leaving out what's zero: "2 new ·
// 3 updated · 8 kept".
export const importCountsLabel = (plan: ImportPlan): string =>
  [
    plan.added > 0 ? `${plan.added} new` : "",
    plan.updated > 0 ? `${plan.updated} updated` : "",
    plan.mode === "add"
      ? plan.kept > 0 ? `${plan.kept} kept` : ""
      : plan.removed > 0 ? `${plan.removed} removed` : ""
  ].filter((part) => part !== "").join(" · ") || "no change"
