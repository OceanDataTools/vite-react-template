import type { JSX } from "react"
import { useState } from "react"
import { useLocalStorage } from "../hooks/useLocalStorage"
import { useLocation } from "react-router-dom"
import { useAppSelector } from "../app/hooks"
import type { RootState } from "../app/store"
import { loggerStatusDisplay } from "../features/openrvdas/loggerStatus"
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome"
import {
  faExpand,
  faCompress,
  faArrowUpRightFromSquare,
  faTriangleExclamation,
} from "@fortawesome/free-solid-svg-icons"
import { DataActivity } from "./DataActivity"
import { LoggerDetailModal } from "./LoggerDetailModal"

// The tile size slider's range, in rem. At the smallest, a typical logger
// name and its status badge still fit on one line; longer names wrap.
const TILE_MIN_REM = 10
const TILE_MAX_REM = 22

export function LoggerStatusPanel({
  fullHeight = false,
  expanded = false,
  onExpandedChange,
}: {
  fullHeight?: boolean
  expanded?: boolean
  onExpandedChange?: (v: boolean) => void
} = {}): JSX.Element {
  const { pathname } = useLocation()
  const [storedTileRem, setTileRem] = useLocalStorage(
    "loggerStatusPanel.tileRem",
    TILE_MAX_REM,
  )
  // A size saved when the slider went lower is brought into range.
  const tileRem = Math.min(TILE_MAX_REM, Math.max(TILE_MIN_REM, storedTileRem))

  const loggers = useAppSelector((s: RootState) => s.openrvdas.loggers)
  const loggerStatuses = useAppSelector(
    (s: RootState) => s.openrvdas.loggerStatuses,
  )
  const managerReporting = useAppSelector(
    (s: RootState) => s.openrvdas.managerReporting,
  )
  const loggerActivity = useAppSelector(
    (s: RootState) => s.openrvdas.loggerActivity,
  )
  const loggerLastLevel = useAppSelector(
    (s: RootState) => s.openrvdas.loggerLastLevel,
  )

  const [detailLogger, setDetailLogger] = useState<string | null>(null)

  const outerClass = expanded
    ? "flex-1 flex flex-col min-h-0 bg-base-200"
    : `card bg-base-200 shadow-sm border border-base-300 ${fullHeight ? "flex-1 flex flex-col min-h-0" : ""}`
  const innerClass = expanded
    ? "flex-1 flex flex-col min-h-0 space-y-2 py-3 px-5"
    : `card-body py-3 px-5 space-y-2 ${fullHeight ? "flex-1 flex flex-col min-h-0" : ""}`

  return (
    <>
      <div className={outerClass}>
        <div className={innerClass}>
          <div className="flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <h2 className="card-title text-base font-semibold">Loggers</h2>
              {pathname !== "/status" && (
                <button
                  className="btn btn-ghost btn-xs opacity-40 hover:opacity-100"
                  onClick={() => window.open("/status", "_blank")}
                  title="Open in new window"
                >
                  <FontAwesomeIcon icon={faArrowUpRightFromSquare} />
                </button>
              )}
            </div>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={TILE_MIN_REM}
                max={TILE_MAX_REM}
                step={0.5}
                value={tileRem}
                onChange={e => {
                  setTileRem(Number(e.target.value))
                }}
                className="range range-xs w-24 opacity-60 hover:opacity-100"
                title="Tile size"
              />
              {onExpandedChange && (
                <button
                  className="btn btn-xs btn-ghost opacity-60 hover:opacity-100"
                  onClick={() => {
                    onExpandedChange(!expanded)
                  }}
                  title={expanded ? "Collapse" : "Expand to full screen"}
                >
                  <FontAwesomeIcon icon={expanded ? faCompress : faExpand} />
                </button>
              )}
            </div>
          </div>

          <div
            className={`overflow-y-auto ${expanded || fullHeight ? "flex-1 min-h-0" : ""}`}
          >
            {loggers.length === 0 ? (
              <p className="text-sm opacity-50">No loggers configured</p>
            ) : (
              <div
                className="grid gap-3"
                style={{
                  gridTemplateColumns: `repeat(auto-fill, minmax(${String(tileRem)}rem, 1fr))`,
                }}
              >
                {(() => {
                  // 0 at the smallest tiles, 1 at the largest.
                  const t =
                    (tileRem - TILE_MIN_REM) / (TILE_MAX_REM - TILE_MIN_REM)
                  const nameFontSize = `${(0.65 + t * 0.55).toFixed(2)}rem`
                  const configFontSize = `${(0.55 + t * 0.35).toFixed(2)}rem`
                  // 1.25 x the name, as Font Awesome's "lg" on the Dashboard
                  const iconFontSize = `${((0.65 + t * 0.55) * 1.25).toFixed(2)}rem`
                  const dotSize = `${(0.4 + t * 0.3).toFixed(2)}rem`
                  const badgeSizeClass =
                    tileRem < 12.5
                      ? "badge-xs"
                      : tileRem < 16.5
                        ? "badge-sm"
                        : "badge-md"

                  return loggers.map(logger => {
                    const cdsEntry = loggerStatuses[logger.id] as
                      (typeof loggerStatuses)[string] | undefined
                    const {
                      statusIsFresh,
                      label: statusLabel,
                      badgeClass,
                    } = loggerStatusDisplay(logger, cdsEntry, managerReporting)

                    const lvl = loggerLastLevel[logger.id] as
                      (typeof loggerLastLevel)[string] | undefined
                    const hasWarning = lvl != null && lvl.levelno >= 30
                    const isError = hasWarning && lvl.levelno >= 40

                    return (
                      <div
                        key={logger.id}
                        className="bg-base-300 border border-base-content/10 p-3 flex flex-col gap-1 min-w-0 overflow-hidden cursor-pointer hover:bg-base-content/10 transition-colors"
                        onClick={() => {
                          setDetailLogger(logger.id)
                        }}
                      >
                        {/* Wraps when the name and badges don't fit on one
                            line, so the badges move below the name rather
                            than off the tile. */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                          {/* The tile opens the logger's detail; its name is
                              the button, so the tile can be reached with the
                              keyboard. The tile's hover is the only one: the
                              whole tile is the target. As on the Dashboard, a warning
                              triangle follows the name when its last message
                              was a warning or worse. */}
                          <button
                            type="button"
                            className="cursor-pointer font-mono font-medium shrink-0 inline-flex items-center gap-1.5"
                            style={{ fontSize: nameFontSize }}
                            onClick={e => {
                              e.stopPropagation()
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
                                style={{ fontSize: iconFontSize }}
                                className={
                                  isError ? "text-error" : "text-warning"
                                }
                              />
                            )}
                          </button>
                          <DataActivity
                            entry={cdsEntry}
                            fresh={statusIsFresh}
                            record={loggerActivity[logger.id]}
                            dotSize={dotSize}
                            badgeSizeClass={badgeSizeClass}
                          />
                          <span
                            className={`badge ${badgeSizeClass} ${badgeClass} shrink-0 ml-auto`}
                          >
                            {statusLabel}
                          </span>
                        </div>
                        {logger.active_config && (
                          <span
                            className="font-mono opacity-40 truncate"
                            style={{ fontSize: configFontSize }}
                            title={logger.active_config}
                          >
                            {logger.active_config}
                          </span>
                        )}
                      </div>
                    )
                  })
                })()}
              </div>
            )}
          </div>
        </div>
      </div>

      <LoggerDetailModal
        loggerId={detailLogger}
        onClose={() => {
          setDetailLogger(null)
        }}
      />
    </>
  )
}
