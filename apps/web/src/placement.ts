import { Schema } from "effect"

// Where the provider folders live. Dev builds switch between them live from
// the toggle at the bottom; every other build only ever shows the default.
export const Placement = Schema.Literals(["chips", "menu", "grouped"])
export type Placement = typeof Placement.Type

export const defaultPlacement: Placement = "chips"

export const placements: ReadonlyArray<{ readonly placement: Placement; readonly label: string }> = [
  { placement: "chips", label: "Folder chips" },
  { placement: "menu", label: "Top bar menu" },
  { placement: "grouped", label: "Grouped board" }
]
