import { createSlice } from "@reduxjs/toolkit"
import type { PayloadAction } from "@reduxjs/toolkit"
import type { Cruise, Mode, Logger } from "./openrvdasThunks"
import {
  fetchCruiseThunk,
  fetchModesThunk,
  fetchLoggersThunk,
  activateModeThunk,
  activateConfigThunk,
  loadConfigurationThunk,
} from "./openrvdasThunks"
import { modeConfigFor } from "./modeConfig"

// A logger's entry in the logger_status message.
export type LoggerStatus = {
  status: string
  config: string | null
}

// A logger's latest status:activity:<logger> record from its ActivityWriter
// (OpenRVDAS #765), as the backend forwards it in logger_activity messages,
// about once a second while the logger runs. age is how old the record was,
// in seconds, when the backend sent it.
export type LoggerActivityRecord = {
  records: number | null
  seconds_since_data: number | null
  deadman_seconds: number | null
  stale: boolean | null
  age: number
}

// The same, plus when it arrived (Date.now()), so a logger that stops
// publishing can be forgotten (see expireLoggerActivity).
export type LoggerActivity = LoggerActivityRecord & { receivedAt: number }

// A logger's activity is forgotten once no record has arrived for this long:
// several of its once-a-second reports, plus the backend's resubscribe gaps.
export const ACTIVITY_EXPIRY_MS = 5_000

export type LogEntry = {
  source: string
  timestamp: number
  levelname: string
  levelno: number
  message: string
}

// "connected"    — FastAPI WS up AND CachedDataServer reachable
// "degraded"     — FastAPI WS up BUT CachedDataServer unreachable
// "connecting"   — WS not yet open (initial connect or reconnecting)
// "disconnected" — WS closed / failed
export type WSStatus = "connected" | "degraded" | "connecting" | "disconnected"

const MAX_LOG_ENTRIES = 500

// Matches logger_supervisor's "Called start_logger for <id>: <config>" message,
// which is the server-side signal that a logger has been (re)started with its
// new config.  The CDS timestamp of this message becomes the clear boundary for
// that logger's warning indicator so that only post-reconfiguration errors show.
const START_LOGGER_RE = /Called start_logger for ([A-Za-z0-9_-]+):/

type OpenRVDASState = {
  cruise: Cruise | null
  modes: Mode[]
  loggers: Logger[]
  loggerStatuses: Record<string, LoggerStatus>
  // Whether logger_manager is reporting, from the backend's manager_status
  // message; null until the backend says, or while disconnected. While it's
  // false, loggerStatuses and the loggers' running flags may be out of date.
  managerReporting: boolean | null
  loggerActivity: Record<string, LoggerActivity>
  logEntries: LogEntry[]
  loggerLastLevel: Record<string, { levelname: string; levelno: number }>
  // Per-logger Unix timestamp set when the supervisor acknowledges a config
  // change for that logger.  addLogEntries ignores entries older than this
  // value, so history re-delivered after a reconnect doesn't resurrect
  // indicators from before the last reconfiguration.
  loggerLastLevelClearedAt: Record<string, number>
  loading: boolean
  activatingCount: number
  error: string | null
  loadingConfig: boolean
  loadConfigError: string | null
  // Status of the single /updates/ws connection owned by useLoggerStateWS.
  wsStatus: WSStatus
}

const initialState: OpenRVDASState = {
  cruise: null,
  modes: [],
  loggers: [],
  loggerStatuses: {},
  managerReporting: null,
  loggerActivity: {},
  logEntries: [],
  loggerLastLevel: {},
  loggerLastLevelClearedAt: {},
  loading: false,
  activatingCount: 0,
  error: null,
  loadingConfig: false,
  loadConfigError: null,
  wsStatus: "connecting",
}

export const openrvdasSlice = createSlice({
  name: "openrvdas",
  initialState,
  reducers: {
    clearError(state) {
      state.error = null
    },
    clearLoadConfigError(state) {
      state.loadConfigError = null
    },
    // Each logger_status message is a full snapshot, so it replaces the last
    // one: a logger missing from it has been removed.
    setLoggerStatuses(
      state,
      action: PayloadAction<Record<string, LoggerStatus>>,
    ) {
      state.loggerStatuses = action.payload
    },
    setManagerReporting(state, action: PayloadAction<boolean | null>) {
      state.managerReporting = action.payload
    },
    clearLoggerStatuses(state) {
      state.loggerStatuses = {}
    },
    // Merge a logger_activity message, which carries only the loggers with
    // a new record. receivedAt is the time it arrived (Date.now()).
    setLoggerActivity: {
      reducer(
        state,
        action: PayloadAction<{
          records: Record<string, LoggerActivityRecord>
          receivedAt: number
        }>,
      ) {
        const { records, receivedAt } = action.payload
        for (const [id, record] of Object.entries(records)) {
          state.loggerActivity[id] = { ...record, receivedAt }
        }
      },
      prepare(records: Record<string, LoggerActivityRecord>) {
        return { payload: { records, receivedAt: Date.now() } }
      },
    },
    // Forget the activity of loggers with no record in ACTIVITY_EXPIRY_MS
    // before now (Date.now()).
    expireLoggerActivity(state, action: PayloadAction<number>) {
      const cutoff = action.payload - ACTIVITY_EXPIRY_MS
      for (const [id, activity] of Object.entries(state.loggerActivity)) {
        if (activity.receivedAt < cutoff) {
          Reflect.deleteProperty(state.loggerActivity, id)
        }
      }
    },
    clearLoggerActivity(state) {
      state.loggerActivity = {}
    },
    setWsStatus(state, action: PayloadAction<WSStatus>) {
      state.wsStatus = action.payload
    },
    optimisticallyActivateMode(state, action: PayloadAction<string>) {
      const targetMode = state.modes.find(m => m.id === action.payload)
      if (!targetMode) return
      state.modes.forEach(m => {
        m.active = m.id === action.payload
      })
      // Update active_config for each logger; indicator clearing is deferred
      // until the supervisor's "Called start_logger" message arrives so that
      // the server-side CDS timestamp is used as the boundary (no clock skew).
      state.loggers.forEach(logger => {
        const newConfig = modeConfigFor(logger, targetMode)
        if (newConfig !== null) logger.active_config = newConfig
      })
    },
    addLogEntries(state, action: PayloadAction<LogEntry[]>) {
      state.logEntries = [...state.logEntries, ...action.payload].slice(
        -MAX_LOG_ENTRIES,
      )
      for (const entry of action.payload) {
        // Skip entries older than the last supervisor-acknowledged reconfiguration
        // for this source, so history re-delivered after a reconnect doesn't
        // resurrect indicators from before the last config change.
        if (
          entry.timestamp <= (state.loggerLastLevelClearedAt[entry.source] ?? 0)
        )
          continue

        // When the supervisor starts a logger with its new config, use the CDS
        // timestamp of that message as the clear boundary for that logger.
        if (entry.source === "logger_manager") {
          const m = START_LOGGER_RE.exec(entry.message)
          if (m) {
            const loggerId = m[1]
            state.loggerLastLevelClearedAt[loggerId] = entry.timestamp
            Reflect.deleteProperty(state.loggerLastLevel, loggerId)
          }
        }

        state.loggerLastLevel[entry.source] = {
          levelname: entry.levelname,
          levelno: entry.levelno,
        }
      }
    },
    clearLogEntries(state) {
      state.logEntries = []
    },
    optimisticallyActivateConfig(
      state,
      action: PayloadAction<{ loggerId: string; configId: string }>,
    ) {
      const logger = state.loggers.find(l => l.id === action.payload.loggerId)
      // Update active_config only; indicator clearing is deferred to the
      // supervisor's "Called start_logger" message (server-side timestamp).
      if (logger) logger.active_config = action.payload.configId
    },
  },
  extraReducers: builder => {
    builder
      .addCase(fetchCruiseThunk.fulfilled, (state, action) => {
        state.cruise = action.payload
      })
      .addCase(fetchModesThunk.pending, state => {
        state.loading = true
        state.error = null
      })
      .addCase(fetchModesThunk.fulfilled, (state, action) => {
        state.loading = false
        state.modes = action.payload
      })
      .addCase(fetchModesThunk.rejected, (state, action) => {
        state.loading = false
        state.error = action.payload ?? "Failed to fetch modes"
      })
      .addCase(fetchLoggersThunk.fulfilled, (state, action) => {
        state.loggers = action.payload
      })
      .addCase(activateModeThunk.pending, state => {
        state.activatingCount += 1
        state.error = null
      })
      .addCase(activateModeThunk.fulfilled, state => {
        state.activatingCount = Math.max(0, state.activatingCount - 1)
      })
      .addCase(activateModeThunk.rejected, (state, action) => {
        state.activatingCount = Math.max(0, state.activatingCount - 1)
        state.error = action.error.message ?? "Failed to activate mode"
      })
      .addCase(activateConfigThunk.pending, state => {
        state.activatingCount += 1
        state.error = null
      })
      .addCase(activateConfigThunk.fulfilled, state => {
        state.activatingCount = Math.max(0, state.activatingCount - 1)
      })
      .addCase(activateConfigThunk.rejected, (state, action) => {
        state.activatingCount = Math.max(0, state.activatingCount - 1)
        state.error = action.error.message ?? "Failed to activate config"
      })
      .addCase(loadConfigurationThunk.pending, state => {
        state.loadingConfig = true
        state.loadConfigError = null
      })
      .addCase(loadConfigurationThunk.fulfilled, state => {
        state.loadingConfig = false
        state.loadConfigError = null
        state.loggerStatuses = {}
        state.loggerLastLevel = {}
        state.loggerLastLevelClearedAt = {}
      })
      .addCase(loadConfigurationThunk.rejected, (state, action) => {
        state.loadingConfig = false
        state.loadConfigError =
          action.error.message ?? "Failed to load configuration"
      })
  },
})

export const {
  clearError,
  clearLoadConfigError,
  setLoggerStatuses,
  setManagerReporting,
  clearLoggerStatuses,
  setLoggerActivity,
  expireLoggerActivity,
  clearLoggerActivity,
  setWsStatus,
  addLogEntries,
  clearLogEntries,
  optimisticallyActivateMode,
  optimisticallyActivateConfig,
} = openrvdasSlice.actions
export default openrvdasSlice.reducer
