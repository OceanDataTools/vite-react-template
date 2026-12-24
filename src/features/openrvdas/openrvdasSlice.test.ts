import { describe, expect, it } from "vitest"
import reducer, {
  ACTIVITY_EXPIRY_MS,
  clearLoggerActivity,
  expireLoggerActivity,
  setLoggerActivity,
  setLoggerStatuses,
  setManagerReporting,
} from "./openrvdasSlice"

const record = (records: number) => ({
  records,
  seconds_since_data: 0.2,
  deadman_seconds: null,
  stale: false,
  age: 0.1,
})

const initial = reducer(undefined, { type: "init" })

describe("logger activity", () => {
  it("merges each message into the loggers it names, stamped on arrival", () => {
    const before = Date.now()
    let state = reducer(
      initial,
      setLoggerActivity({ gyr1: record(1), s330: record(5) }),
    )
    state = reducer(state, setLoggerActivity({ gyr1: record(2) }))

    expect(state.loggerActivity.gyr1.records).toBe(2)
    expect(state.loggerActivity.s330.records).toBe(5)
    expect(state.loggerActivity.gyr1.receivedAt).toBeGreaterThanOrEqual(before)
  })

  it("forgets loggers with no record in ACTIVITY_EXPIRY_MS", () => {
    const state = {
      ...initial,
      loggerActivity: {
        old: { ...record(1), receivedAt: 1_000 },
        edge: { ...record(1), receivedAt: 2_000 },
        live: { ...record(1), receivedAt: 5_000 },
      },
    }
    const now = 2_000 + ACTIVITY_EXPIRY_MS
    const after = reducer(state, expireLoggerActivity(now))
    expect(Object.keys(after.loggerActivity).sort()).toEqual(["edge", "live"])
  })

  it("leaves the state alone when nothing has expired", () => {
    const state = reducer(initial, setLoggerActivity({ gyr1: record(1) }))
    expect(reducer(state, expireLoggerActivity(Date.now()))).toBe(state)
  })

  it("clears everything", () => {
    const state = reducer(initial, setLoggerActivity({ gyr1: record(1) }))
    expect(reducer(state, clearLoggerActivity()).loggerActivity).toEqual({})
  })
})

describe("logger statuses", () => {
  it("replaces the last snapshot, so removed loggers clear", () => {
    let state = reducer(
      initial,
      setLoggerStatuses({
        gyr1: { status: "RUNNING", config: "gyr1->on" },
        s330: { status: "RUNNING", config: "s330->on" },
      }),
    )
    state = reducer(
      state,
      setLoggerStatuses({ gyr1: { status: "EXITED", config: "gyr1->off" } }),
    )
    expect(state.loggerStatuses).toEqual({
      gyr1: { status: "EXITED", config: "gyr1->off" },
    })
    expect(reducer(state, setLoggerStatuses({})).loggerStatuses).toEqual({})
  })

  it("stores whether logger_manager is reporting", () => {
    expect(initial.managerReporting).toBeNull()
    const down = reducer(initial, setManagerReporting(false))
    expect(down.managerReporting).toBe(false)
    expect(reducer(down, setManagerReporting(null)).managerReporting).toBeNull()
  })
})
