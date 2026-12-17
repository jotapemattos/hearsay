import type { Indicator } from "#domain/ReportedStatus"

// The headline for a page whose platform gives a state but no sentence,
// worded as Atlassian Statuspage words its own so every row reads alike.
export const describe = (indicator: Indicator): string => {
  switch (indicator) {
    case "none":
      return "All Systems Operational"
    case "minor":
      return "Partially Degraded Service"
    case "major":
      return "Partial System Outage"
    case "critical":
      return "Major System Outage"
    case "maintenance":
      return "Service Under Maintenance"
  }
}
