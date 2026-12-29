import type { JSX } from "react"
import { useEffect, useRef, useState } from "react"
import { useAppDispatch, useAppSelector } from "../app/hooks"
import type { RootState } from "../app/store"
import {
  clearError,
  clearLoadConfigError,
  optimisticallyActivateMode,
  optimisticallyActivateConfig,
} from "../features/openrvdas/openrvdasSlice"
import {
  fetchCruiseThunk,
  fetchModesThunk,
  fetchLoggersThunk,
  activateModeThunk,
  activateConfigThunk,
  loadConfigurationThunk,
  previewConfigurationThunk,
} from "../features/openrvdas/openrvdasThunks"
import type { ConfigPreview } from "../features/openrvdas/openrvdasThunks"
import { loggersOffMode, modeConfigFor } from "../features/openrvdas/modeConfig"
import { loggerStatusDisplay } from "../features/openrvdas/loggerStatus"
import { ConfigFileBrowser } from "../components/ConfigFileBrowser"
import { DataActivity } from "../components/DataActivity"
import { LogPanel } from "../components/LogPanel"
import { LoggerDetailModal } from "../components/LoggerDetailModal"
import { ConfirmChangeModal } from "../components/ConfirmChangeModal"
import { dump as yamlDump } from "js-yaml"
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome"
import {
  faTriangleExclamation,
  faArrowUpRightFromSquare,
  faFileCircleExclamation,
  faCopy,
  faCheck,
} from "@fortawesome/free-solid-svg-icons"

const FALLBACK_POLL_MS = 60_000

function formatDate(iso: string | null): string {
  if (!iso) return "—"
  return new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  })
}

export const Dashboard = (): JSX.Element => {
  const dispatch = useAppDispatch()
  const {
    cruise,
    modes,
    loggers,
    loggerStatuses,
    managerReporting,
    loggerActivity,
    loggerLastLevel,
    loading,
    activatingCount,
    error,
    loadingConfig,
    loadConfigError,
  } = useAppSelector((state: RootState) => state.openrvdas)
  const configFileChanged = cruise?.config_file_changed ?? false
  const activating = activatingCount > 0
  const activeMode = modes.find(m => m.active) ?? null
  const isAuthenticated = useAppSelector(
    (state: RootState) => !!state.auth.token,
  )

  const dialogRef = useRef<HTMLDialogElement>(null)
  const [selectedFile, setSelectedFile] = useState<string | null>(null)
  const [detailLogger, setDetailLogger] = useState<string | null>(null)

  const cruiseConfigViewRef = useRef<HTMLDialogElement>(null)
  const [cruiseConfigPreview, setCruiseConfigPreview] =
    useState<ConfigPreview | null>(null)
  const [cruiseConfigLoading, setCruiseConfigLoading] = useState(false)
  const [cruiseConfigError, setCruiseConfigError] = useState<string | null>(
    null,
  )
  const [cruiseConfigCopied, setCruiseConfigCopied] = useState(false)

  const openCruiseConfigView = async () => {
    if (!cruise?.config_filename) return
    setCruiseConfigPreview(null)
    setCruiseConfigError(null)
    setCruiseConfigLoading(true)
    cruiseConfigViewRef.current?.showModal()
    const result = await dispatch(
      previewConfigurationThunk(cruise.config_filename),
    )
    setCruiseConfigLoading(false)
    if (previewConfigurationThunk.fulfilled.match(result)) {
      setCruiseConfigPreview(result.payload)
    } else {
      setCruiseConfigError(
        result.payload ?? result.error.message ?? "Failed to load config",
      )
    }
  }

  const [loggerFilter, setLoggerFilter] = useState("")

  const [previewStep, setPreviewStep] = useState<"select" | "preview">("select")
  const [previewing, setPreviewing] = useState(false)
  const [preview, setPreview] = useState<ConfigPreview | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewCanGoBack, setPreviewCanGoBack] = useState(true)
  const [fileChangedChecking, setFileChangedChecking] = useState(false)
  // Whether the Load dialog is open. Its file browser is mounted only while
  // it is, so each opening lists the files afresh, with the current login.
  // Mounted from page load, it fetched before the session was restored,
  // got 401 "No authentication provided", and kept showing it.
  const [loadOpen, setLoadOpen] = useState(false)
  // A config or mode change waiting to be confirmed. The dropdown and the
  // mode buttons ask first: a mis-click, or an arrow key on a focused
  // dropdown, would otherwise change what the loggers run at once.
  const [pendingChange, setPendingChange] = useState<
    | { kind: "config"; loggerId: string; configId: string }
    | { kind: "mode"; modeId: string }
    | null
  >(null)
  const confirmChange = () => {
    const change = pendingChange
    setPendingChange(null)
    if (!change || activating) return
    if (change.kind === "config") {
      dispatch(
        optimisticallyActivateConfig({
          loggerId: change.loggerId,
          configId: change.configId,
        }),
      )
      void dispatch(activateConfigThunk(change.configId))
    } else {
      dispatch(optimisticallyActivateMode(change.modeId))
      void dispatch(activateModeThunk(change.modeId))
    }
  }

  const openLoadModal = () => {
    setSelectedFile(null)
    setPreviewStep("select")
    setPreview(null)
    setPreviewError(null)
    setPreviewCanGoBack(true)
    void dispatch(clearLoadConfigError())
    setLoadOpen(true)
    dialogRef.current?.showModal()
  }

  const closeLoadModal = () => {
    dialogRef.current?.close()
  }

  const handlePreview = async () => {
    if (!selectedFile || previewing) return
    setPreviewing(true)
    setPreviewError(null)
    const result = await dispatch(previewConfigurationThunk(selectedFile))
    setPreviewing(false)
    if (previewConfigurationThunk.fulfilled.match(result)) {
      setPreview(result.payload)
      setPreviewStep("preview")
    } else {
      setPreviewError(
        result.payload ?? result.error.message ?? "Preview failed",
      )
    }
  }

  const handleFileChangedReload = async () => {
    if (!cruise?.config_filename || fileChangedChecking) return
    setFileChangedChecking(true)
    const result = await dispatch(
      previewConfigurationThunk(cruise.config_filename),
    )
    setFileChangedChecking(false)
    if (previewConfigurationThunk.fulfilled.match(result)) {
      const p = result.payload
      if (p.errors.length === 0) {
        void dispatch(loadConfigurationThunk(cruise.config_filename))
      } else {
        setSelectedFile(cruise.config_filename)
        setPreview(p)
        setPreviewStep("preview")
        setPreviewCanGoBack(false)
        setPreviewError(null)
        void dispatch(clearLoadConfigError())
        setLoadOpen(true)
        dialogRef.current?.showModal()
      }
    } else {
      setSelectedFile(cruise.config_filename)
      setPreviewError(
        result.payload ?? result.error.message ?? "Preview failed",
      )
      setPreviewStep("select")
      void dispatch(clearLoadConfigError())
      setLoadOpen(true)
      dialogRef.current?.showModal()
    }
  }

  const handleLoadSubmit = (e: React.SubmitEvent) => {
    e.preventDefault()
    if (!selectedFile || loadingConfig) return
    void dispatch(loadConfigurationThunk(selectedFile)).then(result => {
      if (loadConfigurationThunk.fulfilled.match(result)) closeLoadModal()
    })
  }

  const wsStatus = useAppSelector(
    (state: RootState) => state.openrvdas.wsStatus,
  )
  const backendConnected = wsStatus === "connected" || wsStatus === "degraded"

  useEffect(() => {
    void dispatch(fetchCruiseThunk())
    void dispatch(fetchModesThunk())
    void dispatch(fetchLoggersThunk())

    const interval = setInterval(() => {
      void dispatch(fetchCruiseThunk())
      void dispatch(fetchModesThunk())
      void dispatch(fetchLoggersThunk())
    }, FALLBACK_POLL_MS)

    return () => {
      clearInterval(interval)
    }
  }, [dispatch])

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-5xl mx-auto">
      {error && (
        <div role="alert" className="alert alert-error">
          <span>{error}</span>
          <button
            className="btn btn-ghost btn-xs"
            onClick={() => void dispatch(clearError())}
          >
            ✕
          </button>
        </div>
      )}

      {/* Cruise Info */}
      <div className="card bg-base-200 shadow-sm border border-base-300">
        <div className="card-body py-4 px-5">
          <div className="flex items-center justify-between">
            <h2 className="card-title text-base font-semibold">Cruise</h2>
            {isAuthenticated && (
              <button
                className="btn btn-xs btn-ghost"
                disabled={!backendConnected}
                onClick={openLoadModal}
              >
                Load config
              </button>
            )}
          </div>
          {cruise ? (
            <div className="flex flex-wrap gap-x-8 gap-y-1 text-sm">
              <span>
                <span className="opacity-50 mr-1">ID</span>
                <span className="font-mono font-medium">
                  {cruise.cruise_id}
                </span>
              </span>
              <span>
                <span className="opacity-50 mr-1">Start</span>
                {formatDate(cruise.start)}
              </span>
              <span>
                <span className="opacity-50 mr-1">End</span>
                {formatDate(cruise.end)}
              </span>
              <span className="flex items-center gap-2">
                <span className="opacity-50 mr-1">Config</span>
                {(() => {
                  // The file's name opens the processed config, as a
                  // logger's name opens its detail. Plain text when
                  // logged out, since viewing it needs a login.
                  if (!cruise.config_filename) {
                    return <span className="font-mono">—</span>
                  }
                  const parts = cruise.config_filename.split("/")
                  const idx = parts.findIndex(
                    p => p === "local" || p === "test",
                  )
                  const shown =
                    idx >= 0
                      ? parts.slice(idx).join("/")
                      : cruise.config_filename
                  return isAuthenticated ? (
                    <button
                      type="button"
                      className="cursor-pointer hover:font-bold font-mono"
                      onClick={() => void openCruiseConfigView()}
                      title="View processed config"
                    >
                      {shown}
                    </button>
                  ) : (
                    <span className="font-mono">{shown}</span>
                  )
                })()}
                {configFileChanged && (
                  <button
                    className="badge badge-warning badge-sm gap-1 cursor-pointer hover:badge-success disabled:opacity-50 disabled:cursor-not-allowed"
                    title="Config file has changed on disk — click to validate and apply"
                    disabled={
                      !isAuthenticated ||
                      !backendConnected ||
                      loadingConfig ||
                      fileChangedChecking
                    }
                    onClick={() => void handleFileChangedReload()}
                  >
                    {fileChangedChecking ? (
                      <span className="loading loading-spinner loading-xs" />
                    ) : (
                      <FontAwesomeIcon icon={faFileCircleExclamation} />
                    )}
                    file changed, click to apply updates
                  </button>
                )}
              </span>
            </div>
          ) : (
            <p className="text-sm opacity-50">No cruise loaded</p>
          )}
        </div>
      </div>

      {/* Mode Selector */}
      <div className="card bg-base-200 shadow-sm border border-base-300">
        <div className="card-body py-4 px-5">
          <div className="flex items-center gap-3 mb-2">
            <h2 className="card-title text-base font-semibold">Mode</h2>
            {activating && (
              <span className="loading loading-spinner loading-xs opacity-60" />
            )}
            {!isAuthenticated && modes.length > 0 && (
              <span className="text-xs opacity-40">log in to change</span>
            )}
          </div>

          {loading && modes.length === 0 ? (
            <span className="loading loading-spinner loading-sm" />
          ) : modes.length === 0 ? (
            <p className="text-sm opacity-50">No modes configured</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {modes.map(mode => {
                // The mode buttons are a toggle group: the active mode is
                // selected (aria-pressed), not disabled, so it keeps its
                // primary colour. Clicking it does nothing unless a logger
                // has been switched off its mode config; then it puts them
                // all back. The other buttons are disabled when no mode
                // change can happen; the active one stays coloured then too
                // (logged out, or a change in progress), because which mode
                // is active is still true. Only a lost backend connection
                // greys it, since the state shown may then be stale. (Not
                // aria-disabled either: daisyUI greys that like disabled.
                // aria-pressed and the title still say what it is.)
                const offMode = mode.active
                  ? loggersOffMode(loggers, mode).length
                  : 0
                const cannotChange =
                  !isAuthenticated || !backendConnected || activating
                const alreadyActive = mode.active && offMode === 0
                const inert = mode.active && backendConnected && cannotChange
                return (
                  <button
                    key={mode.id}
                    type="button"
                    aria-pressed={mode.active}
                    className={`btn btn-sm ${
                      mode.active
                        ? "btn-primary"
                        : "btn-ghost border border-base-300 hover:border-primary"
                    } ${alreadyActive || inert ? "cursor-default" : ""}`}
                    disabled={cannotChange && !inert}
                    onClick={() => {
                      if (cannotChange || alreadyActive) return
                      setPendingChange({ kind: "mode", modeId: mode.id })
                    }}
                    title={
                      !isAuthenticated
                        ? "Log in to change mode"
                        : offMode > 0
                          ? `Reset ${String(offMode)} logger${offMode === 1 ? "" : "s"} to the ${mode.id} configs`
                          : undefined
                    }
                  >
                    {mode.active && <span>{offMode > 0 ? "↺" : "✓"}</span>}
                    <span className="font-mono">{mode.id}</span>
                    {mode.default && (
                      <span className="badge badge-ghost badge-xs">
                        default
                      </span>
                    )}
                    {offMode > 0 && (
                      <span className="badge badge-warning badge-xs">
                        {offMode} changed
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* Logger Table */}
      <div className="card bg-base-200 shadow-sm border border-base-300">
        <div className="card-body py-4 px-5">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <h2 className="card-title text-base font-semibold">Loggers</h2>
              <button
                className="btn btn-ghost btn-xs opacity-40 hover:opacity-100"
                onClick={() => window.open("/status", "_blank")}
                title="Open logger status in new window"
              >
                <FontAwesomeIcon icon={faArrowUpRightFromSquare} />
              </button>
            </div>
            {loggers.length > 0 && (
              <input
                type="text"
                className="input input-xs input-bordered font-mono w-40"
                placeholder="filter loggers…"
                value={loggerFilter}
                onChange={e => {
                  setLoggerFilter(e.target.value)
                }}
              />
            )}
          </div>

          {loading && loggers.length === 0 ? (
            <span className="loading loading-spinner loading-sm" />
          ) : loggers.length === 0 ? (
            <p className="text-sm opacity-50">No loggers configured</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="table table-sm">
                <thead>
                  <tr>
                    <th className="w-1/4">Logger</th>
                    <th>Active Config</th>
                    <th className="w-24 text-center">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {loggers
                    .filter(l =>
                      l.id.toLowerCase().includes(loggerFilter.toLowerCase()),
                    )
                    .map(logger => {
                      const cdsEntry = loggerStatuses[logger.id] as
                        (typeof loggerStatuses)[string] | undefined
                      const {
                        statusIsFresh,
                        label: statusLabel,
                        badgeClass,
                      } = loggerStatusDisplay(
                        logger,
                        cdsEntry,
                        managerReporting,
                        "running",
                      )
                      const modeConfig = modeConfigFor(logger, activeMode)
                      const isOffMode =
                        modeConfig !== null &&
                        logger.active_config !== modeConfig
                      const offModeTitle = isOffMode
                        ? `Not the ${activeMode?.id ?? ""} mode default (${modeConfig})`
                        : undefined
                      return (
                        <tr key={logger.id} className="hover">
                          <td className="font-mono text-sm">
                            <div className="flex items-center gap-1.5">
                              {(() => {
                                // The logger's name opens its detail. A
                                // warning triangle follows it when its last
                                // message was a warning or worse; otherwise
                                // the name stands alone.
                                const lvl = loggerLastLevel[logger.id] as
                                  (typeof loggerLastLevel)[string] | undefined
                                const hasWarning =
                                  lvl !== undefined && lvl.levelno >= 30
                                const isError = hasWarning && lvl.levelno >= 40
                                return (
                                  <button
                                    type="button"
                                    className="cursor-pointer hover:font-bold font-mono inline-flex items-center gap-1.5"
                                    onClick={() => {
                                      setDetailLogger(logger.id)
                                    }}
                                    title={
                                      hasWarning
                                        ? `Last message: ${lvl.levelname} — click to view recent logs`
                                        : "View logger detail"
                                    }
                                  >
                                    {logger.id}
                                    {hasWarning && (
                                      <FontAwesomeIcon
                                        icon={faTriangleExclamation}
                                        size="lg"
                                        className={
                                          isError
                                            ? "text-error"
                                            : "text-warning"
                                        }
                                      />
                                    )}
                                  </button>
                                )
                              })()}
                              <DataActivity
                                entry={cdsEntry}
                                fresh={statusIsFresh}
                                record={loggerActivity[logger.id]}
                              />
                            </div>
                          </td>
                          <td>
                            <div className="flex items-center gap-2">
                              {isAuthenticated && logger.configs.length > 1 ? (
                                <select
                                  className={`select select-xs select-bordered font-mono w-full max-w-xs ${
                                    isOffMode ? "select-warning" : ""
                                  }`}
                                  title={offModeTitle}
                                  value={logger.active_config ?? ""}
                                  disabled={!backendConnected || activating}
                                  onChange={e => {
                                    if (activating) return
                                    // The select stays on the running config
                                    // (its value is active_config) until the
                                    // change is confirmed.
                                    setPendingChange({
                                      kind: "config",
                                      loggerId: logger.id,
                                      configId: e.target.value,
                                    })
                                  }}
                                >
                                  {logger.configs.map(configId => (
                                    <option key={configId} value={configId}>
                                      {configId}
                                      {configId === modeConfig
                                        ? " (mode default)"
                                        : ""}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span
                                  className={`font-mono text-sm ${
                                    isOffMode ? "text-warning" : ""
                                  }`}
                                  title={offModeTitle}
                                >
                                  {logger.active_config ?? "—"}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="text-center">
                            <span className={`badge badge-sm ${badgeClass}`}>
                              {statusLabel}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      <LogPanel />

      {/* Load Config Modal */}
      <dialog
        ref={dialogRef}
        className="modal"
        onClose={() => {
          setLoadOpen(false)
        }}
      >
        <div
          className={`modal-box flex flex-col ${previewStep === "preview" ? "max-w-3xl max-h-[85vh]" : ""}`}
        >
          {/* Step 1: file selection */}
          {previewStep === "select" && (
            <>
              <h3 className="font-bold text-lg mb-4">Load Configuration</h3>
              <div className="space-y-4">
                {loadOpen && (
                  <ConfigFileBrowser
                    selected={selectedFile}
                    onSelect={setSelectedFile}
                  />
                )}
                {previewError && (
                  <div role="alert" className="alert alert-error text-sm py-2">
                    <span>{previewError}</span>
                  </div>
                )}
                <div className="modal-action mt-2">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={closeLoadModal}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={!selectedFile || previewing}
                    onClick={() => void handlePreview()}
                  >
                    {previewing && (
                      <span className="loading loading-spinner loading-xs" />
                    )}
                    Preview
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Step 2: preview result */}
          {previewStep === "preview" && preview && (
            <>
              <h3 className="font-bold text-lg mb-1 shrink-0">
                Configuration Preview
              </h3>
              <p className="text-sm opacity-60 font-mono mb-3 shrink-0">
                {selectedFile}
              </p>

              {preview.errors.length > 0 && (
                <div className="mb-3 shrink-0">
                  <p className="text-sm font-semibold text-error mb-1">
                    Errors ({preview.errors.length})
                  </p>
                  <ul className="bg-error/10 border border-error/30 rounded-box p-2 space-y-1">
                    {preview.errors.map((e, i) => (
                      <li key={i} className="text-xs font-mono text-error">
                        {e}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {preview.warnings.length > 0 && (
                <div className="mb-3 shrink-0">
                  <p className="text-sm font-semibold text-warning mb-1">
                    Warnings ({preview.warnings.length})
                  </p>
                  <ul className="bg-warning/10 border border-warning/30 rounded-box p-2 space-y-1">
                    {preview.warnings.map((w, i) => (
                      <li key={i} className="text-xs font-mono text-warning">
                        {w}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="text-sm font-semibold mb-1 shrink-0">
                Processed Configuration
              </p>
              <div className="flex-1 overflow-y-auto min-h-0">
                <pre className="bg-base-300 rounded-box p-3 text-xs font-mono whitespace-pre-wrap break-words">
                  {JSON.stringify(preview.config, null, 2)}
                </pre>
              </div>

              {loadConfigError && (
                <div
                  role="alert"
                  className="alert alert-error text-sm py-2 mt-3 shrink-0"
                >
                  <span>{loadConfigError}</span>
                </div>
              )}

              <div className="modal-action mt-3 shrink-0">
                {previewCanGoBack && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setPreviewStep("select")
                      setPreview(null)
                    }}
                    disabled={loadingConfig}
                  >
                    Back
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={closeLoadModal}
                  disabled={loadingConfig}
                >
                  {previewCanGoBack ? "Cancel" : "Close"}
                </button>
                {previewCanGoBack && preview.errors.length === 0 && (
                  <form onSubmit={handleLoadSubmit}>
                    <button
                      type="submit"
                      className="btn btn-primary btn-sm"
                      disabled={loadingConfig}
                    >
                      {loadingConfig && (
                        <span className="loading loading-spinner loading-xs" />
                      )}
                      Apply Configuration
                    </button>
                  </form>
                )}
              </div>
            </>
          )}
        </div>
        <form method="dialog" className="modal-backdrop">
          <button>close</button>
        </form>
      </dialog>

      {(() => {
        if (!pendingChange) return null
        if (pendingChange.kind === "config") {
          const logger = loggers.find(l => l.id === pendingChange.loggerId)
          const modeConfig = logger ? modeConfigFor(logger, activeMode) : null
          return (
            <ConfirmChangeModal
              isOpen
              title="Change config"
              confirmLabel="Switch"
              onConfirm={confirmChange}
              onCancel={() => {
                setPendingChange(null)
              }}
            >
              <p>
                Switch{" "}
                <span className="font-mono font-semibold">
                  {pendingChange.loggerId}
                </span>{" "}
                from{" "}
                <span className="font-mono font-semibold">
                  {logger?.active_config ?? "none"}
                </span>{" "}
                to{" "}
                <span className="font-mono font-semibold">
                  {pendingChange.configId}
                </span>
                ?
              </p>
              {activeMode &&
                modeConfig !== null &&
                pendingChange.configId !== modeConfig && (
                  <p className="text-warning text-sm">
                    <span className="font-mono">{pendingChange.configId}</span>{" "}
                    isn't the {activeMode.id} mode default.
                  </p>
                )}
            </ConfirmChangeModal>
          )
        }
        const mode = modes.find(m => m.id === pendingChange.modeId)
        const changing = mode ? loggersOffMode(loggers, mode).length : 0
        const plural = changing === 1 ? "" : "s"
        const isReset = mode?.active ?? false
        return (
          <ConfirmChangeModal
            isOpen
            title={isReset ? "Reset loggers" : "Change mode"}
            confirmLabel={isReset ? "Reset" : "Switch"}
            onConfirm={confirmChange}
            onCancel={() => {
              setPendingChange(null)
            }}
          >
            <p>
              {isReset ? (
                <>
                  Reset {changing} logger{plural} to the{" "}
                  <span className="font-mono font-semibold">
                    {pendingChange.modeId}
                  </span>{" "}
                  configs?
                </>
              ) : (
                <>
                  Switch to mode{" "}
                  <span className="font-mono font-semibold">
                    {pendingChange.modeId}
                  </span>
                  ? This changes the config of {changing} logger{plural}.
                </>
              )}
            </p>
          </ConfirmChangeModal>
        )
      })()}

      <LoggerDetailModal
        loggerId={detailLogger}
        onClose={() => {
          setDetailLogger(null)
        }}
      />

      {/* Cruise Processed Config Modal */}
      <dialog ref={cruiseConfigViewRef} className="modal">
        <div className="modal-box max-w-3xl max-h-[85vh] flex flex-col">
          <h3 className="font-bold text-lg mb-1 shrink-0">
            Processed Configuration
          </h3>
          <p className="text-sm opacity-60 font-mono mb-3 shrink-0">
            {cruise?.config_filename}
          </p>
          {cruiseConfigLoading ? (
            <div className="flex justify-center py-8">
              <span className="loading loading-spinner loading-md" />
            </div>
          ) : cruiseConfigError ? (
            <div role="alert" className="alert alert-error text-sm py-2">
              <span>{cruiseConfigError}</span>
            </div>
          ) : (
            cruiseConfigPreview && (
              <>
                {cruiseConfigPreview.errors.length > 0 && (
                  <div className="mb-3 shrink-0">
                    <p className="text-sm font-semibold text-error mb-1">
                      Errors ({cruiseConfigPreview.errors.length})
                    </p>
                    <ul className="bg-error/10 border border-error/30 rounded-box p-2 space-y-1">
                      {cruiseConfigPreview.errors.map((e, i) => (
                        <li key={i} className="text-xs font-mono text-error">
                          {e}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {cruiseConfigPreview.warnings.length > 0 && (
                  <div className="mb-3 shrink-0">
                    <p className="text-sm font-semibold text-warning mb-1">
                      Warnings ({cruiseConfigPreview.warnings.length})
                    </p>
                    <ul className="bg-warning/10 border border-warning/30 rounded-box p-2 space-y-1">
                      {cruiseConfigPreview.warnings.map((w, i) => (
                        <li key={i} className="text-xs font-mono text-warning">
                          {w}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="flex justify-end shrink-0 mb-2">
                  <button
                    className="btn btn-ghost btn-sm btn-square"
                    title="Copy to clipboard"
                    onClick={() => {
                      void navigator.clipboard
                        .writeText(yamlDump(cruiseConfigPreview.config))
                        .then(() => {
                          setCruiseConfigCopied(true)
                          setTimeout(() => {
                            setCruiseConfigCopied(false)
                          }, 2000)
                        })
                    }}
                  >
                    <FontAwesomeIcon
                      icon={cruiseConfigCopied ? faCheck : faCopy}
                      className={cruiseConfigCopied ? "text-success" : ""}
                    />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto min-h-0">
                  <pre className="bg-base-300 rounded-box p-3 text-xs font-mono whitespace-pre-wrap break-words">
                    {yamlDump(cruiseConfigPreview.config)}
                  </pre>
                </div>
              </>
            )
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
    </div>
  )
}
