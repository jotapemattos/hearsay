import { type ProbeResult, timelineLength } from "@hearsay/core/domain/Observation"
import { latencies, probeTone, type ProbeTone } from "@hearsay/core/domain/Signals"

const levels = "▁▂▃▄▅▆▇█"

export interface Cell {
  readonly char: string
  readonly tone: ProbeTone | "empty"
}

// Latency over the last probes as block characters, one cell per probe,
// newest on the right, scaled to the slowest. A failed probe is a ×, and one
// that hid its status a shaded block. Empty slots on the left keep every
// row's sparkline the same width.
export const sparkline = (probes: ReadonlyArray<ProbeResult>): ReadonlyArray<Cell> => {
  const recent = probes.slice(-timelineLength)
  const max = Math.max(1, ...latencies({ probes: recent }).filter((latency) => latency !== undefined))
  const cells = recent.map((probe): Cell => ({
    char: probe._tag === "ProbeFailed"
      ? "×"
      : probe._tag === "ProbeReachable"
      ? "░"
      : levels[Math.min(levels.length - 1, Math.floor((probe.latencyMillis / max) * (levels.length - 1)))] ?? "▁",
    tone: probeTone(probe)
  }))
  return [...Array.from({ length: timelineLength - cells.length }, (): Cell => ({ char: " ", tone: "empty" })), ...cells]
}
