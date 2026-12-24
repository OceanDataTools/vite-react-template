import { describe, expect, it } from "vitest"
import { loggerStatusDisplay, UNKNOWN_STATUS } from "./loggerStatus"
import type { Logger } from "./openrvdasThunks"

const logger = (active: string | null, running: boolean): Logger => ({
  id: "gyr1",
  configs: ["gyr1->off", "gyr1->on"],
  active_config: active,
  running,
})

describe("loggerStatusDisplay", () => {
  it("shows the CDS status for the active config", () => {
    const d = loggerStatusDisplay(
      logger("gyr1->on", true),
      { status: "FAILED", config: "gyr1->on" },
      true,
    )
    expect(d).toEqual({
      statusIsFresh: true,
      effectiveStatus: "FAILED",
      label: "FAILED",
      badgeClass: "badge-error",
    })
  })

  it("falls back on the database for another config's status", () => {
    const d = loggerStatusDisplay(
      logger("gyr1->on", true),
      { status: "EXITED", config: "gyr1->off" },
      true,
    )
    expect(d.statusIsFresh).toBe(false)
    expect(d.effectiveStatus).toBeNull()
    expect(d.label).toBe("RUNNING")
    expect(d.badgeClass).toBe("badge-success")
  })

  it("uses the caller's label for the database's running flag", () => {
    const d = loggerStatusDisplay(
      logger("gyr1->on", true),
      undefined,
      true,
      "running",
    )
    expect(d.label).toBe("running")
  })

  it("shows EXITED when nothing says the logger runs", () => {
    const d = loggerStatusDisplay(logger(null, false), undefined, true)
    expect(d.label).toBe("EXITED")
    expect(d.badgeClass).toBe("badge-ghost")
  })

  it("trusts the statuses while the backend hasn't reported on the manager", () => {
    const d = loggerStatusDisplay(
      logger("gyr1->on", true),
      { status: "RUNNING", config: "gyr1->on" },
      null,
    )
    expect(d.label).toBe("RUNNING")
  })

  it("shows UNKNOWN while logger_manager isn't reporting", () => {
    for (const running of [true, false]) {
      const d = loggerStatusDisplay(
        logger("gyr1->on", running),
        { status: "RUNNING", config: "gyr1->on" },
        false,
      )
      expect(d.label).toBe(UNKNOWN_STATUS)
      expect(d.effectiveStatus).toBeNull()
      expect(d.badgeClass).toContain("badge-warning")
      // Still reported, for the data activity indicator
      expect(d.statusIsFresh).toBe(true)
    }
  })
})
