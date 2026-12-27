// Helpers for the Test Connection page (src/pages/TestConnectionPage.tsx).
//
// What the backend will build is decided by OpenRVDAS (openrvdas #767):
// readers whose own class allows connection tests, module: only under
// local., contrib. or logger., nested reader/readers, and no transforms,
// writers or mirror_to anywhere. These helpers only make that easier to
// meet; the backend enforces it.
import { dump as yamlDump } from "js-yaml"

/** A reader as GET /api/v1/test-connection/readers lists it. */
export type ReaderParameter = {
  name: string
  required: boolean
  default: unknown
}

export type ReaderInfo = {
  class: string
  module: string
  summary: string
  parameters: ReaderParameter[]
}

/** A YAML value, on one line where it fits (lists and mappings in flow style). */
function yamlValue(value: unknown): string {
  return yamlDump(value, { flowLevel: 0, lineWidth: -1 }).trimEnd()
}

/**
 * A starting config for a reader, from its constructor parameters:
 * required ones are left blank to fill in, and ones with defaults are
 * commented out, showing the default, so uncommenting one is all it takes
 * to change it.
 */
export function readerYaml(reader: ReaderInfo): string {
  const lines = [`class: ${reader.class}`]
  if (reader.parameters.length > 0) {
    lines.push("kwargs:")
    for (const p of reader.parameters) {
      lines.push(
        p.required
          ? `  ${p.name}:  # required`
          : `  # ${p.name}: ${yamlValue(p.default)}`,
      )
    }
  }
  return lines.join("\n")
}

/** Keys Test Connection refuses at any depth (openrvdas #767). */
const REFUSED_KEYS = ["transforms", "writers", "writer", "mirror_to"]

/**
 * A copy of a reader taken from a logger config, without what Test
 * Connection refuses: transforms, writers and mirror_to, at any depth.
 * module: and nested readers are kept. Returns the keys it removed.
 */
export function testableReader(reader: Record<string, unknown>): {
  reader: Record<string, unknown>
  removed: string[]
} {
  const removed = new Set<string>()

  const clean = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(clean)
    if (node === null || typeof node !== "object") return node
    const out: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(node)) {
      if (REFUSED_KEYS.includes(key)) {
        removed.add(key)
        continue
      }
      out[key] = clean(value)
    }
    return out
  }

  return {
    reader: clean(reader) as Record<string, unknown>,
    removed: [...removed].sort(),
  }
}

/** YAML for an imported reader, noting anything removed from it. */
export function importedReaderYaml(reader: Record<string, unknown>): string {
  const { reader: cleaned, removed } = testableReader(reader)
  const yaml = yamlDump(cleaned).trimEnd()
  if (removed.length === 0) return yaml
  return (
    `# Removed ${removed.join(", ")}: Test Connection only builds readers.\n` +
    yaml
  )
}

/**
 * The readers of a logger config: its `readers`, which may be one reader
 * or a list of them.
 */
export function configReaders(
  config: Record<string, unknown>,
): Record<string, unknown>[] {
  const readers = config.readers
  if (Array.isArray(readers)) {
    return readers.filter(
      (r): r is Record<string, unknown> => r !== null && typeof r === "object",
    )
  }
  if (readers !== null && typeof readers === "object") {
    return [readers as Record<string, unknown>]
  }
  return []
}

/**
 * How the page treats a status message from the backend:
 * - "end": the run is over ("eof" when the reader has no more data,
 *   "stopped" always last);
 * - "warning": the run continues, but something needs attention (a shared
 *   UDP port, records dropped because the page can't keep up);
 * - "info": anything else ("started").
 */
export function statusKind(message: string): "end" | "warning" | "info" {
  if (message === "eof" || message === "stopped") return "end"
  if (message.startsWith("warning:") || /^dropped \d+ records?$/.test(message))
    return "warning"
  return "info"
}

/** A status message as the page shows it. */
export function statusText(message: string): string {
  return message === "eof" ? "End of data (eof)" : message
}
