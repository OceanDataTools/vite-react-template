import type { Logger, Mode } from "./openrvdasThunks"

// The config that `mode` assigns to `logger`, or null if the mode doesn't
// name one of the logger's configs.
export function modeConfigFor(
  logger: Logger,
  mode: Mode | null,
): string | null {
  if (!mode) return null
  return logger.configs.find(c => mode.configs.includes(c)) ?? null
}

// Loggers whose active config differs from the one `mode` assigns them, i.e.
// the loggers that re-activating `mode` would change.
export function loggersOffMode(loggers: Logger[], mode: Mode | null): Logger[] {
  return loggers.filter(l => {
    const expected = modeConfigFor(l, mode)
    return expected !== null && l.active_config !== expected
  })
}
