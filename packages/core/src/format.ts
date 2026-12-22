import type { ComponentStatus, Indicator } from "#domain/ReportedStatus"
import type { FetchError } from "#domain/FetchError"
import type { ProbeResult } from "#domain/Observation"
import { DateTime, Duration, Match } from "effect"

// Pure display helpers shared by every view. Views call them with values
// from the Model or query results, so they stay pure themselves.

// Shown wherever a value is missing, never a blank or "NaN".
export const missing = "—"

const plural = new Intl.PluralRules("en")
const integer = new Intl.NumberFormat("en")

// A whole number with grouping, "1,234", or the missing mark.
export const integerOrMissing = (n: number): string => Number.isFinite(n) ? integer.format(n) : missing

// `count(3, "incident")` is "3 incidents". The plural form is chosen by
// `Intl.PluralRules`, so a language with more forms only changes this table.
export const count = (n: number, one: string, other = `${one}s`): string =>
  Number.isFinite(n) ? `${integerOrMissing(n)} ${plural.select(n) === "one" ? one : other}` : missing

// The status page's host, for the second line of a row.
export const host = (url: string): string => URL.parse(url)?.host ?? missing

export type Tone = "ok" | "minor" | "major" | "critical" | "maintenance"

export const indicatorTone = (indicator: Indicator): Tone =>
  indicator === "none" ? "ok" : indicator

export const isAffected = (status: ComponentStatus): boolean => status !== "operational"

const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 })

// 0.95 is "95%", 1 is "100%", and only a full set of successes reads 100%:
// 0.9995 is "99.9%", rounded down, never up. A share that's only the most it
// could be reads "≤100%", unless it's 0, which can't be any less.
export const uptimeLabel = (share: number | undefined, atMost = false): string =>
  share === undefined || !Number.isFinite(share)
    ? missing
    : `${atMost && share > 0 ? "≤" : ""}${percent.format(Math.floor(share * 1000) / 1000)}`

// 87 is "87 ms", 12_345 is "12.3 s".
export const latencyLabel = (millis: number | undefined): string =>
  millis === undefined || !Number.isFinite(millis)
    ? missing
    : millis < 10_000
    ? `${integer.format(Math.round(millis))} ms`
    : `${new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(millis / 1000)} s`

const clockTime = new Intl.DateTimeFormat("en", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23"
})
const calendarDate = new Intl.DateTimeFormat("en", { dateStyle: "medium" })
const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" })

// The time of day of a sample, for logs: "18:41:30".
export const timeLabel = (at: DateTime.Utc): string => clockTime.format(DateTime.toDate(at))

// "5 minutes ago" up to a week before `now`, then the date. `now` is passed
// in, the newest sample's time, so views never read the clock themselves.
export const sinceLabel = (at: DateTime.Utc, now: DateTime.Utc): string => {
  const seconds = (DateTime.toEpochMillis(now) - DateTime.toEpochMillis(at)) / 1000
  if (seconds >= 7 * 24 * 3600) return calendarDate.format(DateTime.toDate(at))
  if (seconds < 60) return "just now"
  if (seconds < 3600) return relative.format(-Math.floor(seconds / 60), "minute")
  if (seconds < 24 * 3600) return relative.format(-Math.floor(seconds / 3600), "hour")
  return relative.format(-Math.floor(seconds / (24 * 3600)), "day")
}

// What a probe that got an answer says: its status, or that the browser hid
// it, and how long it took. "200 · 87 ms", "hidden · 87 ms".
export const probeAnswerLabel = (probe: Exclude<ProbeResult, { readonly _tag: "ProbeFailed" }>): string =>
  `${probe._tag === "ProbeOk" ? probe.status : "hidden"} · ${latencyLabel(probe.latencyMillis)}`

// What a failed request says, for a status page read or for a probe.
export const fetchErrorLabel = (error: FetchError, subject: "status page" | "probe"): string =>
  Match.valueTags(error, {
    Timeout: ({ afterMillis }) => `Timed out after ${afterMillis / 1000}s`,
    // A status page with no API where its kind keeps one (404) isn't down:
    // it's one hearsay doesn't know how to read.
    HttpError: ({ status }) =>
      subject === "probe"
        ? `Answered ${status}`
        : status === 404
        ? "hearsay can't read this page"
        : `Status page answered ${status}`,
    NetworkError: () => subject === "status page" ? "Couldn't reach the status page" : "Couldn't reach it",
    DecodeError: () => subject === "status page" ? "Status page sent something unexpected" : "Unexpected response"
  })

// A polling interval in its largest whole unit: "30s", "1m", "2h".
export const intervalLabel = (interval: Duration.Duration): string => {
  const seconds = Duration.toSeconds(interval)
  return seconds % 3600 === 0 ? `${seconds / 3600}h` : seconds % 60 === 0 ? `${seconds / 60}m` : `${seconds}s`
}
