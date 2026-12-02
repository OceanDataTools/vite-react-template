import { describe, expect, it } from "vitest"
import { loggersOffMode, modeConfigFor } from "./modeConfig"
import type { Logger, Mode } from "./openrvdasThunks"

const logger = (id: string, active: string | null): Logger => ({
  id,
  configs: [`${id}->off`, `${id}->net`, `${id}->file/net`],
  active_config: active,
  running: active !== null,
})

const mode = (id: string, configs: string[]): Mode => ({
  id,
  active: true,
  default: false,
  configs,
})

describe("modeConfigFor", () => {
  it("returns the config the mode assigns the logger", () => {
    const m = mode("underway", ["gyr1->net", "s330->file/net"])
    expect(modeConfigFor(logger("gyr1", null), m)).toBe("gyr1->net")
    expect(modeConfigFor(logger("s330", null), m)).toBe("s330->file/net")
  })

  it("returns null with no mode, or when the mode doesn't name the logger", () => {
    expect(modeConfigFor(logger("gyr1", null), null)).toBeNull()
    expect(
      modeConfigFor(logger("gyr1", null), mode("port", ["s330->off"])),
    ).toBeNull()
  })
})

describe("loggersOffMode", () => {
  const m = mode("underway", ["gyr1->net", "s330->file/net"])

  it("is empty when every logger runs its mode config", () => {
    expect(
      loggersOffMode(
        [logger("gyr1", "gyr1->net"), logger("s330", "s330->file/net")],
        m,
      ),
    ).toEqual([])
  })

  it("lists loggers switched to a non-mode config", () => {
    const off = loggersOffMode(
      [logger("gyr1", "gyr1->off"), logger("s330", "s330->file/net")],
      m,
    )
    expect(off.map(l => l.id)).toEqual(["gyr1"])
  })

  it("ignores loggers the mode doesn't mention", () => {
    expect(loggersOffMode([logger("knud", "knud->off")], m)).toEqual([])
  })
})
