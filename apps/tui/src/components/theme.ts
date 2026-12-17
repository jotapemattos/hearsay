import type { ClaimTone } from "@hearsay/core/summary"
import { RGBA } from "@opentui/core"

// Colors from the terminal's own palette, so the user's theme decides what
// they look like and they stay readable on light and dark backgrounds.
export const color = {
  text: RGBA.defaultForeground(),
  muted: RGBA.fromIndex(8),
  red: RGBA.fromIndex(1),
  green: RGBA.fromIndex(2),
  yellow: RGBA.fromIndex(3),
  blue: RGBA.fromIndex(4),
  magenta: RGBA.fromIndex(5),
  brightRed: RGBA.fromIndex(9),
  selected: RGBA.fromIndex(0),
  selectedBg: RGBA.fromIndex(7)
} as const

export const toneColor = (tone: ClaimTone): RGBA => {
  switch (tone) {
    case "ok":
      return color.green
    case "minor":
      return color.yellow
    case "major":
      return color.magenta
    case "critical":
    case "error":
      return color.red
    case "maintenance":
      return color.blue
    case "loading":
      return color.muted
  }
}
