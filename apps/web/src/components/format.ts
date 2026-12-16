import type { ComponentStatus, Indicator } from "#domain/ReportedStatus"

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
