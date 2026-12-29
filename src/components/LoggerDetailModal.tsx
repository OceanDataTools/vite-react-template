import type { JSX } from "react"
import { useRef, useState, useEffect } from "react"
import { useAppDispatch, useAppSelector } from "../app/hooks"
import type { RootState } from "../app/store"
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome"
import { faCopy, faCheck } from "@fortawesome/free-solid-svg-icons"
import { dump as yamlDump } from "js-yaml"
import { EntryRow, logEntriesText } from "./LogPanel"
import { useAuthFetch } from "../hooks/useAuthFetch"
import { modeConfigFor } from "../features/openrvdas/modeConfig"
import { loggerStatusDisplay } from "../features/openrvdas/loggerStatus"
import { activityOf, DataActivity, formatAge } from "./DataActivity"
import { optimisticallyActivateConfig } from "../features/openrvdas/openrvdasSlice"
import { activateConfigThunk } from "../features/openrvdas/openrvdasThunks"

type Props = {
  loggerId: string | null
  onClose: () => void
}

export function LoggerDetailModal({ loggerId, onClose }: Props): JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const logContainerRef = useRef<HTMLDivElement>(null)
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  // Stable ref so the native close listener doesn't need to be re-registered
  // each time the parent re-renders with a new inline onClose arrow function.
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  const dispatch = useAppDispatch()
  const loggers = useAppSelector((s: RootState) => s.openrvdas.loggers)
  const isAuthenticated = useAppSelector((s: RootState) => !!s.auth.token)
  const wsStatus = useAppSelector((s: RootState) => s.openrvdas.wsStatus)
  const activating = useAppSelector(
    (s: RootState) => s.openrvdas.activatingCount > 0,
  )
  const backendConnected = wsStatus === "connected" || wsStatus === "degraded"
  const modes = useAppSelector((s: RootState) => s.openrvdas.modes)
  const loggerStatuses = useAppSelector(
    (s: RootState) => s.openrvdas.loggerStatuses,
  )
  const managerReporting = useAppSelector(
    (s: RootState) => s.openrvdas.managerReporting,
  )
  const loggerActivity = useAppSelector(
    (s: RootState) => s.openrvdas.loggerActivity,
  )
  const logEntries = useAppSelector((s: RootState) => s.openrvdas.logEntries)

  // Fetch results and the copied flag are keyed by what they belong to, so a
  // stale value is ignored during render instead of being reset in an effect.
  const [fetchedConfig, setFetchedConfig] = useState<{
    key: string
    json: string
  } | null>(null)
  const [copiedFor, setCopiedFor] = useState<string | null>(null)
  // The config this modal is applying, and the last failure, each keyed by
  // logger and config so neither carries over to another one.
  const [applying, setApplying] = useState<string | null>(null)
  const [applyError, setApplyError] = useState<{
    key: string
    message: string
  } | null>(null)
  // The config the user clicked to view, if any; otherwise the Config section
  // shows the active config. Keyed by logger, so it doesn't carry over.
  const [viewed, setViewed] = useState<{
    loggerId: string
    configId: string
  } | null>(null)

  const { authFetch } = useAuthFetch()

  // Register the native close event listener once — handles Escape, backdrop, Close button.
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const handler = () => {
      // Drop the cached config so reopening the same logger fetches it fresh,
      // and go back to showing the active config.
      setFetchedConfig(null)
      setViewed(null)
      setApplyError(null)
      onCloseRef.current()
    }
    dialog.addEventListener("close", handler)
    return () => {
      dialog.removeEventListener("close", handler)
    }
  }, [])

  // Show or close the native <dialog> in sync with loggerId.
  useEffect(() => {
    if (loggerId) {
      if (!dialogRef.current?.open) dialogRef.current?.showModal()
    } else {
      if (dialogRef.current?.open) dialogRef.current.close()
    }
  }, [loggerId])

  const loggerConfigs = loggerId
    ? (loggers.find(l => l.id === loggerId)?.configs ?? [])
    : []
  const activeConfig = loggerId
    ? (loggers.find(l => l.id === loggerId)?.active_config ?? null)
    : null
  // The config the Config section shows: the one clicked, if it's still one
  // of this logger's, otherwise the active one.
  const shownConfig =
    viewed?.loggerId === loggerId && loggerConfigs.includes(viewed.configId)
      ? viewed.configId
      : activeConfig
  const configKey =
    loggerId && shownConfig ? JSON.stringify([loggerId, shownConfig]) : null

  // Fetch the config whenever the logger or the config shown changes.
  useEffect(() => {
    if (!configKey || !shownConfig) return
    let cancelled = false
    const store = (json: string) => {
      if (!cancelled) setFetchedConfig({ key: configKey, json })
    }
    authFetch(`/configs/${encodeURIComponent(shownConfig)}`)
      .then(r => r.json())
      .then((d: { config_json?: string }) => {
        store(d.config_json ?? "")
      })
      .catch(() => {
        store("Failed to load config.")
      })
    return () => {
      cancelled = true
    }
  }, [configKey, shownConfig, authFetch])

  const configLoading = configKey !== null && fetchedConfig?.key !== configKey
  const configJson =
    configKey !== null && fetchedConfig?.key === configKey
      ? fetchedConfig.json
      : null
  // Apply the config shown, as the Dashboard's config dropdown does: the
  // same optimistic update and request, with no confirmation step.
  const applyKey = configKey
  const applyShown = () => {
    if (!loggerId || !shownConfig || !applyKey || activating) return
    setApplying(applyKey)
    setApplyError(null)
    dispatch(optimisticallyActivateConfig({ loggerId, configId: shownConfig }))
    void dispatch(activateConfigThunk(shownConfig)).then(result => {
      setApplying(null)
      if (activateConfigThunk.rejected.match(result)) {
        setApplyError({
          key: applyKey,
          message: result.error.message ?? "Failed to activate config",
        })
      }
    })
  }
  const isApplying = configKey !== null && applying === configKey
  const applyFailed = applyError?.key === configKey ? applyError.message : null

  // Which copy button last succeeded: "config:<logger>" or "logs:<logger>".
  const configCopied = loggerId !== null && copiedFor === `config:${loggerId}`
  const logsCopied = loggerId !== null && copiedFor === `logs:${loggerId}`
  const copyToClipboard = (text: string, key: string) => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedFor(key)
      setTimeout(() => {
        setCopiedFor(null)
      }, 2000)
    })
  }

  // Auto-scroll log entries to bottom.
  useEffect(() => {
    const el = logContainerRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [logEntries.length, loggerId])

  const logger = loggerId
    ? (loggers.find(l => l.id === loggerId) ?? null)
    : null
  const cdsEntry = logger
    ? (loggerStatuses[logger.id] as (typeof loggerStatuses)[string] | undefined)
    : undefined
  const activeMode = modes.find(m => m.active) ?? null
  const modeConfig = logger ? modeConfigFor(logger, activeMode) : null
  const isOffMode = modeConfig !== null && logger?.active_config !== modeConfig
  // The Active and Mode Default badges for a config name. Active turns yellow
  // when the logger has been switched away from its mode's config.
  const configBadges = (configId: string) => (
    <>
      {configId === logger?.active_config && (
        <span
          className={`badge badge-xs font-sans ${isOffMode ? "badge-warning" : "badge-primary"}`}
          title={
            isOffMode
              ? `Not the ${activeMode?.id ?? ""} mode default (${modeConfig})`
              : undefined
          }
        >
          Active
        </span>
      )}
      {configId === modeConfig && (
        <span
          className="badge badge-xs badge-outline font-sans"
          title={activeMode ? `Default in mode ${activeMode.id}` : undefined}
        >
          Mode Default
        </span>
      )}
    </>
  )
  const display = logger
    ? loggerStatusDisplay(logger, cdsEntry, managerReporting)
    : null
  const statusIsFresh = display?.statusIsFresh ?? false
  const activityRecord = logger
    ? (loggerActivity[logger.id] as (typeof loggerActivity)[string] | undefined)
    : undefined
  const activity = activityOf(cdsEntry, statusIsFresh, activityRecord)
  const badgeClass = display?.badgeClass ?? "badge-ghost"
  const statusLabel = display?.label ?? "EXITED"

  const recentEntries = loggerId
    ? logEntries
        .filter(
          e =>
            e.source === loggerId ||
            (e.source === "logger_manager" && e.message.includes(loggerId)),
        )
        .slice(-30)
        .sort((a, b) => a.timestamp - b.timestamp)
    : []

  const configYaml = (() => {
    try {
      return yamlDump(JSON.parse(configJson ?? ""))
    } catch {
      return configJson
    }
  })()

  return (
    <dialog ref={dialogRef} className="modal">
      <div className="modal-box max-w-5xl flex flex-col max-h-[80vh]">
        {logger && (
          <>
            <div className="flex items-center gap-3 mb-4 shrink-0">
              <h3 className="font-bold text-lg font-mono">{logger.id}</h3>
              <span className={`badge badge-sm ${badgeClass} ml-auto`}>
                {statusLabel}
              </span>
            </div>

            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm mb-4 shrink-0">
              {activity && (
                <>
                  <dt className="opacity-60">Data</dt>
                  <dd className="flex items-center gap-2">
                    <DataActivity
                      entry={cdsEntry}
                      fresh={statusIsFresh}
                      record={activityRecord}
                    />
                    <span className="font-mono">
                      {activity.records.toLocaleString()} records
                      {activity.secondsSinceData != null &&
                        `, last ${formatAge(activity.secondsSinceData)} ago`}
                    </span>
                  </dd>
                </>
              )}
              {activity?.deadmanSeconds != null && (
                <>
                  <dt className="opacity-60">Deadman</dt>
                  <dd className="font-mono">
                    {formatAge(activity.deadmanSeconds)}
                  </dd>
                </>
              )}
            </dl>

            <div className="flex items-center justify-between shrink-0 mb-1">
              <h4 className="font-semibold text-sm">Recent logs</h4>
              {recentEntries.length > 0 && (
                <button
                  className="btn btn-ghost btn-sm btn-square"
                  title="Copy to clipboard"
                  aria-label="Copy recent logs to clipboard"
                  onClick={() => {
                    copyToClipboard(
                      logEntriesText(recentEntries),
                      `logs:${logger.id}`,
                    )
                  }}
                >
                  <FontAwesomeIcon
                    icon={logsCopied ? faCheck : faCopy}
                    className={logsCopied ? "text-success" : ""}
                  />
                </button>
              )}
            </div>
            <div
              ref={logContainerRef}
              className="bg-base-300 rounded-box p-3 mb-4 overflow-y-auto shrink-0 max-h-48 text-xs"
            >
              {recentEntries.length === 0 ? (
                <p className="text-xs opacity-40 font-mono">No log entries.</p>
              ) : (
                recentEntries.map((e, i) => <EntryRow key={i} entry={e} />)
              )}
            </div>

            {/* One tab per config the logger can run, with its Active and
                Mode Default badges; the selected tab is the config shown
                below. Arrow keys move between tabs, as the ARIA tabs
                pattern expects. */}
            <div className="flex items-end justify-between gap-2 shrink-0 mb-1">
              {logger.configs.length === 0 ? (
                <h4 className="font-semibold text-sm">Config</h4>
              ) : (
                <div
                  role="tablist"
                  aria-label="Configs"
                  className="tabs tabs-border tabs-sm flex-wrap"
                  onKeyDown={e => {
                    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return
                    const configs = logger.configs
                    const current = shownConfig
                      ? configs.indexOf(shownConfig)
                      : -1
                    const step = e.key === "ArrowRight" ? 1 : -1
                    const next =
                      (current + step + configs.length) % configs.length
                    setViewed({ loggerId: logger.id, configId: configs[next] })
                    tabRefs.current[next]?.focus()
                    e.preventDefault()
                  }}
                >
                  {logger.configs.map((configId, i) => {
                    const selected = configId === shownConfig
                    return (
                      <button
                        key={configId}
                        ref={el => {
                          tabRefs.current[i] = el
                        }}
                        type="button"
                        role="tab"
                        id={`logger-config-tab-${String(i)}`}
                        aria-selected={selected}
                        aria-controls="logger-config-panel"
                        tabIndex={
                          selected || (!shownConfig && i === 0) ? 0 : -1
                        }
                        className={`tab font-mono gap-1.5 ${selected ? "tab-active" : ""}`}
                        onClick={() => {
                          setViewed({ loggerId: logger.id, configId })
                        }}
                      >
                        {configId}
                        {configBadges(configId)}
                      </button>
                    )
                  })}
                </div>
              )}
              {shownConfig && !configLoading && configJson && (
                <button
                  className="btn btn-ghost btn-sm btn-square"
                  title="Copy to clipboard"
                  aria-label="Copy config to clipboard"
                  onClick={() => {
                    copyToClipboard(configYaml ?? "", `config:${logger.id}`)
                  }}
                >
                  <FontAwesomeIcon
                    icon={configCopied ? faCheck : faCopy}
                    className={configCopied ? "text-success" : ""}
                  />
                </button>
              )}
            </div>
            <div
              id="logger-config-panel"
              role={logger.configs.length > 0 ? "tabpanel" : undefined}
              aria-labelledby={
                shownConfig && logger.configs.includes(shownConfig)
                  ? `logger-config-tab-${String(logger.configs.indexOf(shownConfig))}`
                  : undefined
              }
              className="flex-1 overflow-y-auto min-h-0"
            >
              {!shownConfig ? (
                <p className="text-xs opacity-40 font-mono">
                  No active config.
                </p>
              ) : configLoading ? (
                <div className="flex justify-center py-6">
                  <span className="loading loading-spinner loading-sm" />
                </div>
              ) : (
                <pre className="bg-base-300 rounded-box p-3 text-xs font-mono whitespace-pre-wrap break-words">
                  {configYaml}
                </pre>
              )}
            </div>
          </>
        )}
        <div className="modal-action mt-3 shrink-0 items-center">
          {applyFailed && (
            <span className="text-error text-sm mr-auto">{applyFailed}</span>
          )}
          <form method="dialog">
            <button className="btn btn-sm">Close</button>
          </form>
          {/* Shown, when logged in, for a config the logger isn't running;
              kept while applying so its spinner stays in view after the
              optimistic update makes the config active. */}
          {isAuthenticated &&
            logger &&
            shownConfig &&
            (shownConfig !== logger.active_config || isApplying) && (
              <button
                type="button"
                className="btn btn-primary btn-sm font-mono"
                disabled={!backendConnected || activating}
                onClick={applyShown}
              >
                {isApplying && (
                  <span className="loading loading-spinner loading-xs" />
                )}
                <span className="font-sans">Apply</span> {shownConfig}
              </button>
            )}
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button>close</button>
      </form>
    </dialog>
  )
}
