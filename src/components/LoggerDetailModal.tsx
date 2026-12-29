import type { JSX } from "react"
import { useRef, useState, useEffect } from "react"
import { useAppSelector } from "../app/hooks"
import type { RootState } from "../app/store"
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome"
import { faCopy, faCheck } from "@fortawesome/free-solid-svg-icons"
import { dump as yamlDump } from "js-yaml"
import { EntryRow, logEntriesText } from "./LogPanel"
import { useAuthFetch } from "../hooks/useAuthFetch"
import { modeConfigFor } from "../features/openrvdas/modeConfig"
import { loggerStatusDisplay } from "../features/openrvdas/loggerStatus"
import { activityOf, DataActivity, formatAge } from "./DataActivity"

type Props = {
  loggerId: string | null
  onClose: () => void
}

export function LoggerDetailModal({ loggerId, onClose }: Props): JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const logContainerRef = useRef<HTMLDivElement>(null)
  // Stable ref so the native close listener doesn't need to be re-registered
  // each time the parent re-renders with a new inline onClose arrow function.
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  const loggers = useAppSelector((s: RootState) => s.openrvdas.loggers)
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
      <div className="modal-box max-w-2xl flex flex-col max-h-[80vh]">
        {logger && (
          <>
            <div className="flex items-center gap-3 mb-4 shrink-0">
              <h3 className="font-bold text-lg font-mono">{logger.id}</h3>
              <span className={`badge badge-sm ${badgeClass} ml-auto`}>
                {statusLabel}
              </span>
            </div>

            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm mb-4 shrink-0">
              <dt className="opacity-60">Configs</dt>
              <dd>
                {logger.configs.length === 0 ? (
                  <span className="font-mono opacity-40">none</span>
                ) : (
                  // Every config this logger can run. Click one to show it
                  // in the Config section below; the one shown is bold.
                  <ul className="flex flex-col gap-0.5">
                    {logger.configs.map(configId => (
                      <li key={configId} className="flex items-center gap-2">
                        <button
                          type="button"
                          className={`link link-hover font-mono text-left ${
                            configId === shownConfig ? "font-semibold" : ""
                          }`}
                          aria-current={
                            configId === shownConfig ? "true" : undefined
                          }
                          title={`Show ${configId}`}
                          onClick={() => {
                            setViewed({ loggerId: logger.id, configId })
                          }}
                        >
                          {configId}
                        </button>
                        {configBadges(configId)}
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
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

            <div className="flex items-center justify-between shrink-0 mb-1">
              <h4 className="font-semibold text-sm">
                Config
                {shownConfig && (
                  <>
                    <span className="font-mono font-normal opacity-50 ml-2 mr-2">
                      {shownConfig}
                    </span>
                    {configBadges(shownConfig)}
                  </>
                )}
              </h4>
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
            <div className="flex-1 overflow-y-auto min-h-0">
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
        <div className="modal-action mt-3 shrink-0">
          <form method="dialog">
            <button className="btn btn-sm">Close</button>
          </form>
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button>close</button>
      </form>
    </dialog>
  )
}
