import { timelineLength } from "@hearsay/core/domain/Observation"

const levels = "▁▂▃▄▅▆▇█"

export interface Cell {
  readonly char: string
  readonly failed: boolean
}

// Latency over the last probes as block characters, one cell per probe,
// newest on the right, scaled to the slowest. A failed probe is a ×. Empty
// slots on the left keep every row's sparkline the same width.
export const sparkline = (latencies: ReadonlyArray<number | undefined>): ReadonlyArray<Cell> => {
  const max = Math.max(1, ...latencies.filter((latency) => latency !== undefined))
  const cells = latencies.slice(-timelineLength).map((latency): Cell =>
    latency === undefined
      ? { char: "×", failed: true }
      : { char: levels[Math.min(levels.length - 1, Math.floor((latency / max) * (levels.length - 1)))] ?? "▁", failed: false }
  )
  return [...Array.from({ length: timelineLength - cells.length }, (): Cell => ({ char: " ", failed: false })), ...cells]
}
