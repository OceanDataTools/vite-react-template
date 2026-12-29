import { describe, expect, it } from "vitest"
import { logEntriesText } from "./LogPanel"

describe("logEntriesText", () => {
  it("gives one line per entry: UTC time, level, source, message", () => {
    expect(
      logEntriesText([
        {
          source: "gyr1",
          timestamp: Date.UTC(2026, 11, 29, 8, 41, 2, 345) / 1000,
          levelname: "WARNING",
          levelno: 30,
          message: "No formats matched field_string",
        },
        {
          source: "logger_manager",
          timestamp: Date.UTC(2026, 11, 29, 8, 41, 3) / 1000,
          levelname: "INFO",
          levelno: 20,
          message: "Starting gyr1",
        },
      ]),
    ).toBe(
      "2026-12-29T08:41:02Z WARNING gyr1 No formats matched field_string\n" +
        "2026-12-29T08:41:03Z INFO logger_manager Starting gyr1",
    )
  })

  it("gives an empty string for no entries", () => {
    expect(logEntriesText([])).toBe("")
  })
})
