import { load as yamlLoad } from "js-yaml"
import { describe, expect, it } from "vitest"
import type { ReaderInfo } from "./testConnection"
import {
  configReaders,
  importedReaderYaml,
  readerYaml,
  statusKind,
  statusText,
  testableReader,
} from "./testConnection"

const udp: ReaderInfo = {
  class: "UDPReader",
  module: "logger.readers.udp_reader",
  summary: "Read UDP packets from network.",
  parameters: [
    { name: "port", required: false, default: null },
    { name: "reuseport", required: false, default: false },
    { name: "eol", required: false, default: "\n" },
  ],
}

describe("readerYaml", () => {
  it("comments out parameters with defaults, showing the default", () => {
    expect(readerYaml(udp)).toBe(
      [
        "class: UDPReader",
        "kwargs:",
        "  # port: null",
        "  # reuseport: false",
        '  # eol: "\\n"', // escaped, so the comment stays on one line
      ].join("\n"),
    )
  })

  it("leaves required parameters blank, and is valid YAML", () => {
    const yaml = readerYaml({
      class: "TimeoutReader",
      module: "logger.readers.timeout_reader",
      summary: "",
      parameters: [
        { name: "reader", required: true, default: null },
        { name: "timeout", required: true, default: null },
        { name: "message", required: false, default: null },
        { name: "tags", required: false, default: ["a", "b"] },
      ],
    })
    expect(yaml).toContain("  reader:  # required")
    expect(yaml).toContain("  # tags: [a, b]")
    expect(yamlLoad(yaml)).toEqual({
      class: "TimeoutReader",
      kwargs: { reader: null, timeout: null },
    })
  })

  it("omits kwargs for a reader without parameters", () => {
    expect(
      readerYaml({ class: "X", module: "m", summary: "", parameters: [] }),
    ).toBe("class: X")
  })

  it("gives a config that parses to just the class when all are defaults", () => {
    expect(yamlLoad(readerYaml(udp))).toEqual({
      class: "UDPReader",
      kwargs: null,
    })
  })
})

describe("importing a reader from a config", () => {
  const composed = {
    class: "ComposedReader",
    module: "logger.readers.composed_reader",
    kwargs: {
      readers: [
        { class: "UDPReader", kwargs: { port: 6224 } },
        { class: "SerialReader", kwargs: { port: "/dev/ttyUSB0" } },
      ],
      transforms: [{ class: "PrefixTransform", kwargs: { prefix: "x" } }],
    },
    mirror_to: { class: "ActivityWriter" },
  }

  it("keeps module: and nested readers, and drops what's refused", () => {
    const { reader, removed } = testableReader(composed)
    expect(removed).toEqual(["mirror_to", "transforms"])
    expect(reader).toEqual({
      class: "ComposedReader",
      module: "logger.readers.composed_reader",
      kwargs: {
        readers: [
          { class: "UDPReader", kwargs: { port: 6224 } },
          { class: "SerialReader", kwargs: { port: "/dev/ttyUSB0" } },
        ],
      },
    })
  })

  it("notes what it removed, in a YAML comment", () => {
    const yaml = importedReaderYaml(composed)
    expect(yaml.split("\n")[0]).toBe(
      "# Removed mirror_to, transforms: Test Connection only builds readers.",
    )
    expect(yamlLoad(yaml)).toEqual(testableReader(composed).reader)
  })

  it("adds no note when nothing was removed", () => {
    expect(
      importedReaderYaml({ class: "UDPReader", kwargs: { port: 1 } }),
    ).toBe("class: UDPReader\nkwargs:\n  port: 1")
  })

  it("finds one reader or a list of them", () => {
    const one = { class: "UDPReader" }
    expect(configReaders({ readers: one })).toEqual([one])
    expect(configReaders({ readers: [one, one] })).toEqual([one, one])
    expect(configReaders({ writers: [] })).toEqual([])
  })
})

describe("statuses", () => {
  it.each([
    ["eof", "end"],
    ["stopped", "end"],
    ["dropped 12 records", "warning"],
    ["warning: UDP port 6224 is also read by logger met", "warning"],
    ["started", "info"],
  ] as const)("%s is %s", (message, kind) => {
    expect(statusKind(message)).toBe(kind)
  })

  it("explains eof", () => {
    expect(statusText("eof")).toBe("End of data (eof)")
    expect(statusText("started")).toBe("started")
  })
})
