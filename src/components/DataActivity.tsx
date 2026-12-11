import type { JSX } from "react"
import type {
  DataStatus,
  LoggerStatus,
} from "../features/openrvdas/openrvdasSlice"

// Format an age in seconds compactly: 42s, 5m, 3h, 2d.
export function formatAge(seconds: number): string {
  if (seconds < 60) return `${String(Math.floor(seconds))}s`
  if (seconds < 3600) return `${String(Math.floor(seconds / 60))}m`
  if (seconds < 86400) return `${String(Math.floor(seconds / 3600))}h`
  return `${String(Math.floor(seconds / 86400))}d`
}

export type Activity = {
  records: number
  secondsSinceData: number | null
  // Set when the logger has gone past its deadman threshold
  problem: Exclude<DataStatus, "OK"> | null
}

// The data activity to show for a logger, or null if there's nothing to
// show: the logger isn't RUNNING, its status belongs to a config it is no
// longer running (fresh is false), or the backend doesn't report activity.
export function activityOf(
  entry: LoggerStatus | undefined,
  fresh: boolean,
): Activity | null {
  if (!fresh || entry?.status !== "RUNNING") return null
  if (typeof entry.records !== "number") return null
  const problem =
    entry.data_status === "STALE" || entry.data_status === "NO_DATA"
      ? entry.data_status
      : null
  return {
    records: entry.records,
    secondsSinceData: entry.seconds_since_data ?? null,
    problem,
  }
}

// How often a logger reports its reads to logger_manager
// (STATUS_INTERVAL in OpenRVDAS's server/logger_runner.py). logger_manager
// calls a logger STALE only once it has gone deadman_seconds plus this long
// without data.
const STATUS_INTERVAL_SECONDS = 1

// Whether a STALE or NO_DATA logger has started reading data again.
// logger_manager keeps such a logger STALE/NO_DATA until a second record
// arrives within its threshold, so the latest record can be recent. It must
// be if it is younger than the threshold allows for a real STALE; without
// a threshold, younger than the shortest one possible.
export function isResuming(
  activity: Activity,
  deadmanSeconds?: number | null,
): boolean {
  if (!activity.problem || activity.secondsSinceData == null) return false
  const limit = (deadmanSeconds ?? 0) + STATUS_INTERVAL_SECONDS
  return activity.secondsSinceData <= limit
}

// Tooltip for the deadman badge, e.g. "No data for 42s (threshold 10s)".
export function problemTitle(
  activity: Activity,
  deadmanSeconds?: number | null,
): string {
  const threshold =
    deadmanSeconds != null ? ` (threshold ${formatAge(deadmanSeconds)})` : ""
  if (isResuming(activity, deadmanSeconds)) {
    const age = formatAge(activity.secondsSinceData ?? 0)
    return (
      `Data resumed ${age} ago; OK once the next record arrives in time` +
      threshold
    )
  }
  if (activity.problem === "NO_DATA") {
    return `No data since the logger started${threshold}`
  }
  const age =
    activity.secondsSinceData != null
      ? formatAge(activity.secondsSinceData)
      : "?"
  return `No data for ${age}${threshold}`
}

function problemLabel(
  activity: Activity,
  deadmanSeconds?: number | null,
): string {
  if (isResuming(activity, deadmanSeconds)) return "RESUMING"
  if (activity.problem === "NO_DATA") return "NO DATA"
  return activity.secondsSinceData != null
    ? `STALE ${formatAge(activity.secondsSinceData)}`
    : "STALE"
}

// A running logger's data activity: a dot that blinks each time the logger
// reads more records, and a warning badge when it has gone longer than its
// deadman threshold without data, which reads RESUMING once data has come
// back but logger_manager is still waiting for a second record. Renders
// nothing when there's no activity to show (see activityOf()).
export function DataActivity({
  entry,
  fresh,
  deadmanSeconds,
  dotSize = "0.5rem",
  badgeSizeClass = "badge-xs",
}: {
  entry: LoggerStatus | undefined
  fresh: boolean
  deadmanSeconds?: number | null
  dotSize?: string
  badgeSizeClass?: string
}): JSX.Element | null {
  const activity = activityOf(entry, fresh)
  if (!activity) return null

  const hasData = activity.records > 0
  const dotTitle = hasData
    ? `${activity.records.toLocaleString()} records` +
      (activity.secondsSinceData != null
        ? `, last ${formatAge(activity.secondsSinceData)} ago`
        : "")
    : "No data yet"

  return (
    <>
      {/* Keyed on the count so the dot re-mounts, and blinks, whenever
          more records arrive */}
      <span
        key={activity.records}
        data-testid="data-activity-dot"
        role="img"
        aria-label={dotTitle}
        title={dotTitle}
        className={`inline-block rounded-full shrink-0 ${
          hasData ? "bg-success data-activity-blink" : "bg-base-content/20"
        }`}
        style={{ width: dotSize, height: dotSize }}
      />
      {activity.problem && (
        <span
          className={`badge ${badgeSizeClass} badge-warning shrink-0 whitespace-nowrap`}
          title={problemTitle(activity, deadmanSeconds)}
        >
          {problemLabel(activity, deadmanSeconds)}
        </span>
      )}
    </>
  )
}
