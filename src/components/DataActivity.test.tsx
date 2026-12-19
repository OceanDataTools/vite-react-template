import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import type {
  LoggerActivity,
  LoggerStatus,
} from "../features/openrvdas/openrvdasSlice"
import {
  activityOf,
  DataActivity,
  formatAge,
  problemTitle,
} from "./DataActivity"

const running: LoggerStatus = { status: "RUNNING", config: "gyr1->net" }

const record = (fields: Partial<LoggerActivity> = {}): LoggerActivity => ({
  records: 12,
  seconds_since_data: 0.4,
  deadman_seconds: null,
  stale: false,
  age: 0.2,
  receivedAt: 0,
  ...fields,
})

describe("formatAge", () => {
  it("picks the largest whole unit", () => {
    expect(formatAge(0.4)).toBe("0s")
    expect(formatAge(42)).toBe("42s")
    expect(formatAge(125)).toBe("2m")
    expect(formatAge(7200)).toBe("2h")
    expect(formatAge(200000)).toBe("2d")
  })
})

describe("activityOf", () => {
  it("reports a running logger's activity", () => {
    expect(activityOf(running, true, record({ deadman_seconds: 10 }))).toEqual({
      records: 12,
      secondsSinceData: 0.4,
      deadmanSeconds: 10,
      problem: null,
    })
  })

  it("reports a stale logger as STALE, or NO_DATA if it has read nothing", () => {
    expect(activityOf(running, true, record({ stale: true }))?.problem).toBe(
      "STALE",
    )
    expect(
      activityOf(
        running,
        true,
        record({ stale: true, records: 0, seconds_since_data: null }),
      )?.problem,
    ).toBe("NO_DATA")
    expect(activityOf(running, true, record({ stale: null }))?.problem).toBe(
      null,
    )
  })

  it("shows nothing for status from an older config", () => {
    expect(activityOf(running, false, record())).toBeNull()
  })

  it("shows nothing for a logger that isn't running", () => {
    const exited: LoggerStatus = { status: "EXITED", config: "gyr1->off" }
    expect(activityOf(exited, true, record())).toBeNull()
    expect(activityOf(undefined, true, record())).toBeNull()
  })

  it("shows nothing without a current activity record", () => {
    expect(activityOf(running, true, undefined)).toBeNull()
    expect(activityOf(running, true, record({ records: null }))).toBeNull()
  })
})

describe("problemTitle", () => {
  it("explains a stale logger, with its threshold when known", () => {
    const stale = (deadman: number | null) =>
      activityOf(
        running,
        true,
        record({
          stale: true,
          seconds_since_data: 42,
          deadman_seconds: deadman,
        }),
      )
    const withThreshold = stale(10)
    const without = stale(null)
    if (!withThreshold || !without) throw new Error("no activity")
    expect(problemTitle(withThreshold)).toBe("No data for 42s (threshold 10s)")
    expect(problemTitle(without)).toBe("No data for 42s")
  })

  it("explains a logger that hasn't read anything", () => {
    const noData = activityOf(
      running,
      true,
      record({
        stale: true,
        records: 0,
        seconds_since_data: null,
        deadman_seconds: 30,
      }),
    )
    if (!noData) throw new Error("no activity")
    expect(problemTitle(noData)).toBe(
      "No data since the logger started (threshold 30s)",
    )
  })
})

describe("DataActivity", () => {
  it("renders a blinking dot and no badge when data is flowing", () => {
    render(<DataActivity entry={running} fresh record={record()} />)
    const dot = screen.getByTestId("data-activity-dot")
    expect(dot.className).toContain("data-activity-blink")
    expect(dot.getAttribute("title")).toBe("12 records, last 0s ago")
    expect(screen.queryByText(/STALE|NO DATA/)).toBeNull()
  })

  it("re-mounts the dot, restarting the blink, when records go up", () => {
    const { rerender } = render(
      <DataActivity entry={running} fresh record={record()} />,
    )
    const first = screen.getByTestId("data-activity-dot")
    rerender(
      <DataActivity entry={running} fresh record={record({ age: 0.5 })} />,
    )
    expect(screen.getByTestId("data-activity-dot")).toBe(first)
    rerender(
      <DataActivity entry={running} fresh record={record({ records: 13 })} />,
    )
    expect(screen.getByTestId("data-activity-dot")).not.toBe(first)
  })

  it("renders a still grey dot before any data arrives", () => {
    render(
      <DataActivity
        entry={running}
        fresh
        record={record({ records: 0, seconds_since_data: null })}
      />,
    )
    const dot = screen.getByTestId("data-activity-dot")
    expect(dot.className).not.toContain("data-activity-blink")
    expect(dot.getAttribute("title")).toBe("No data yet")
  })

  it("shows a STALE badge with its age and threshold", () => {
    render(
      <DataActivity
        entry={running}
        fresh
        record={record({
          stale: true,
          seconds_since_data: 42,
          deadman_seconds: 10,
        })}
      />,
    )
    const badge = screen.getByText("STALE 42s")
    expect(badge.getAttribute("title")).toBe("No data for 42s (threshold 10s)")
  })

  it("shows a NO DATA badge", () => {
    render(
      <DataActivity
        entry={running}
        fresh
        record={record({ stale: true, records: 0, seconds_since_data: null })}
      />,
    )
    expect(screen.getByText("NO DATA")).toBeDefined()
  })

  it("renders nothing without activity to show", () => {
    const { container } = render(
      <DataActivity entry={running} fresh record={undefined} />,
    )
    expect(container.innerHTML).toBe("")
  })
})
