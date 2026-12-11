import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import type { LoggerStatus } from "../features/openrvdas/openrvdasSlice"
import {
  activityOf,
  DataActivity,
  formatAge,
  isResuming,
  problemTitle,
} from "./DataActivity"

const running = (fields: Partial<LoggerStatus> = {}): LoggerStatus => ({
  status: "RUNNING",
  config: "gyr1->net",
  records: 12,
  seconds_since_data: 0.4,
  data_status: "OK",
  readers: [{ records: 12, seconds_since_data: 0.4, eof: false }],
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
    expect(activityOf(running(), true)).toEqual({
      records: 12,
      secondsSinceData: 0.4,
      problem: null,
    })
  })

  it("reports STALE and NO_DATA as problems", () => {
    expect(activityOf(running({ data_status: "STALE" }), true)?.problem).toBe(
      "STALE",
    )
    expect(activityOf(running({ data_status: "NO_DATA" }), true)?.problem).toBe(
      "NO_DATA",
    )
    expect(activityOf(running({ data_status: null }), true)?.problem).toBe(null)
  })

  it("shows nothing for status from an older config", () => {
    expect(activityOf(running(), false)).toBeNull()
  })

  it("shows nothing for a logger that isn't running", () => {
    const exited: LoggerStatus = {
      status: "EXITED",
      config: "gyr1->off",
      records: null,
      seconds_since_data: null,
      data_status: null,
      readers: null,
    }
    expect(activityOf(exited, true)).toBeNull()
    expect(activityOf(undefined, true)).toBeNull()
  })

  it("shows nothing when the backend doesn't report activity", () => {
    expect(
      activityOf({ status: "RUNNING", config: "gyr1->net" }, true),
    ).toBeNull()
  })
})

describe("problemTitle", () => {
  it("explains a stale logger, with its threshold when known", () => {
    const stale = activityOf(
      running({ data_status: "STALE", seconds_since_data: 42 }),
      true,
    )
    expect(stale).not.toBeNull()
    if (!stale) return
    expect(problemTitle(stale, 10)).toBe("No data for 42s (threshold 10s)")
    expect(problemTitle(stale, null)).toBe("No data for 42s")
  })

  it("explains a logger that hasn't read anything", () => {
    const noData = activityOf(
      running({ data_status: "NO_DATA", records: 0, seconds_since_data: null }),
      true,
    )
    expect(noData).not.toBeNull()
    if (!noData) return
    expect(problemTitle(noData, 30)).toBe(
      "No data since the logger started (threshold 30s)",
    )
  })
})

describe("isResuming", () => {
  const activity = (fields: Partial<LoggerStatus>) => {
    const result = activityOf(running(fields), true)
    if (!result) throw new Error("no activity")
    return result
  }

  it("is true for a problem logger whose last record is within its threshold", () => {
    expect(
      isResuming(activity({ data_status: "STALE", seconds_since_data: 3 }), 10),
    ).toBe(true)
    expect(
      isResuming(
        activity({ data_status: "NO_DATA", seconds_since_data: 0.2 }),
        10,
      ),
    ).toBe(true)
  })

  it("is false once the data is older than STALE allows", () => {
    expect(
      isResuming(
        activity({ data_status: "STALE", seconds_since_data: 42 }),
        10,
      ),
    ).toBe(false)
  })

  it("without a threshold, is true only for data younger than any STALE", () => {
    expect(
      isResuming(
        activity({ data_status: "STALE", seconds_since_data: 0.4 }),
        null,
      ),
    ).toBe(true)
    expect(
      isResuming(
        activity({ data_status: "STALE", seconds_since_data: 3 }),
        null,
      ),
    ).toBe(false)
  })

  it("is false for an OK logger or one with no data at all", () => {
    expect(isResuming(activity({ seconds_since_data: 0.4 }), 10)).toBe(false)
    expect(
      isResuming(
        activity({
          data_status: "NO_DATA",
          records: 0,
          seconds_since_data: null,
        }),
        10,
      ),
    ).toBe(false)
  })
})

describe("DataActivity", () => {
  it("renders a blinking dot and no badge when data is flowing", () => {
    render(<DataActivity entry={running()} fresh />)
    const dot = screen.getByTestId("data-activity-dot")
    expect(dot.className).toContain("data-activity-blink")
    expect(dot.getAttribute("title")).toBe("12 records, last 0s ago")
    expect(screen.queryByText(/STALE|NO DATA/)).toBeNull()
  })

  it("re-mounts the dot, restarting the blink, when records go up", () => {
    const { rerender } = render(<DataActivity entry={running()} fresh />)
    const first = screen.getByTestId("data-activity-dot")
    rerender(<DataActivity entry={running()} fresh />)
    expect(screen.getByTestId("data-activity-dot")).toBe(first)
    rerender(<DataActivity entry={running({ records: 13 })} fresh />)
    expect(screen.getByTestId("data-activity-dot")).not.toBe(first)
  })

  it("renders a still grey dot before any data arrives", () => {
    render(
      <DataActivity
        entry={running({ records: 0, seconds_since_data: null })}
        fresh
      />,
    )
    const dot = screen.getByTestId("data-activity-dot")
    expect(dot.className).not.toContain("data-activity-blink")
    expect(dot.getAttribute("title")).toBe("No data yet")
  })

  it("shows a STALE badge with its age and threshold", () => {
    render(
      <DataActivity
        entry={running({ data_status: "STALE", seconds_since_data: 42 })}
        fresh
        deadmanSeconds={10}
      />,
    )
    const badge = screen.getByText("STALE 42s")
    expect(badge.getAttribute("title")).toBe("No data for 42s (threshold 10s)")
  })

  it("shows a RESUMING badge, not STALE 0s, once data comes back", () => {
    render(
      <DataActivity
        entry={running({ data_status: "STALE", seconds_since_data: 0.4 })}
        fresh
        deadmanSeconds={10}
      />,
    )
    expect(screen.queryByText(/STALE/)).toBeNull()
    const badge = screen.getByText("RESUMING")
    expect(badge.getAttribute("title")).toBe(
      "Data resumed 0s ago; OK once the next record arrives in time (threshold 10s)",
    )
  })

  it("shows a NO DATA badge", () => {
    render(
      <DataActivity
        entry={running({
          data_status: "NO_DATA",
          records: 0,
          seconds_since_data: null,
        })}
        fresh
      />,
    )
    expect(screen.getByText("NO DATA")).toBeDefined()
  })

  it("renders nothing without activity to show", () => {
    const { container } = render(
      <DataActivity entry={{ status: "RUNNING", config: "c" }} fresh />,
    )
    expect(container.innerHTML).toBe("")
  })
})
