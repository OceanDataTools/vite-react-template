import type { LoggerStatus } from "./openrvdasSlice"
import type { Logger } from "./openrvdasThunks"

// Badge for each status logger_manager reports
export const CDS_STATUS_BADGE: Record<string, string> = {
  RUNNING: "badge-success",
  STARTING: "badge-warning",
  FAILED: "badge-error",
  EXITED: "badge-ghost",
}

// Shown while logger_manager isn't reporting, when neither its last status
// nor the database's running flag (which it also writes) can be trusted
export const UNKNOWN_STATUS = "UNKNOWN"
const UNKNOWN_BADGE = "badge-warning badge-outline"

export type LoggerStatusDisplay = {
  // The CDS status entry is for the logger's active config, so stale data
  // from a previous config doesn't linger after a reload
  statusIsFresh: boolean
  // The CDS status to show, or null to fall back on the database
  effectiveStatus: string | null
  label: string
  badgeClass: string
}

// What to show as a logger's status. managerReporting is whether
// logger_manager is reporting (the backend's manager_status), or null if the
// backend hasn't said, in which case the statuses are trusted as before.
export function loggerStatusDisplay(
  logger: Logger,
  entry: LoggerStatus | undefined,
  managerReporting: boolean | null,
  runningLabel = "RUNNING",
): LoggerStatusDisplay {
  const statusIsFresh =
    logger.active_config != null && entry?.config === logger.active_config
  if (managerReporting === false) {
    return {
      statusIsFresh,
      effectiveStatus: null,
      label: UNKNOWN_STATUS,
      badgeClass: UNKNOWN_BADGE,
    }
  }
  const effectiveStatus = statusIsFresh ? entry.status : null
  return {
    statusIsFresh,
    effectiveStatus,
    label: effectiveStatus ?? (logger.running ? runningLabel : "EXITED"),
    badgeClass: effectiveStatus
      ? (CDS_STATUS_BADGE[effectiveStatus] ?? "badge-ghost")
      : logger.running
        ? "badge-success"
        : "badge-ghost",
  }
}
