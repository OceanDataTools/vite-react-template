import { useEffect, useRef, useState } from "react"
import { useAppDispatch } from "../app/hooks"
import { AppConfig } from "../config"
import {
  fetchCruiseThunk,
  fetchLoggersThunk,
  fetchModesThunk,
} from "../features/openrvdas/openrvdasThunks"
import {
  setLoggerStatuses,
  setManagerReporting,
  setLoggerActivity,
  expireLoggerActivity,
  clearLoggerActivity,
  setWsStatus,
  addLogEntries,
  clearLogEntries,
  type LoggerActivityRecord,
  type LoggerStatus,
  type LogEntry,
  type WSStatus,
} from "../features/openrvdas/openrvdasSlice"

// How often to forget the data activity of loggers that have stopped
// reporting it (see expireLoggerActivity)
const ACTIVITY_EXPIRY_CHECK_MS = 1_000

function wsBaseUrl(): string {
  const base = AppConfig.apiBaseUrl || window.location.origin
  return base.replace(/^http/, "ws")
}

// Owns the app's single /api/v1/updates/ws connection. Mount exactly once (in
// App); each extra mount opens another socket and double-dispatches every
// message. Components read the connection state via state.openrvdas.wsStatus.
export function useLoggerStateWS(): void {
  const dispatch = useAppDispatch()
  const [wsOpen, setWsOpen] = useState(false)
  const [cdsConnected, setCdsConnected] = useState<boolean | null>(null)
  const [connecting, setConnecting] = useState(true)
  const wsRef = useRef<WebSocket | null>(null)
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const unmounted = useRef(false)
  const pendingLogClear = useRef(false)

  useEffect(() => {
    unmounted.current = false
    let retryDelay = 1_000

    function connect() {
      if (unmounted.current) return
      if (retryTimer.current) {
        clearTimeout(retryTimer.current)
        retryTimer.current = null
      }
      setConnecting(true)
      setWsOpen(false)

      const ws = new WebSocket(`${wsBaseUrl()}/api/v1/updates/ws`)
      wsRef.current = ws
      // Events from a socket this hook has replaced or abandoned must be
      // ignored: a superseded socket's close often arrives after its
      // replacement has opened (StrictMode's double mount, HMR, a reconnect
      // racing a slow close), and acting on it would mark the live
      // connection down and orphan it.
      const isCurrent = () => wsRef.current === ws

      ws.onopen = () => {
        if (!isCurrent()) return
        retryDelay = 1_000
        setConnecting(false)
        setWsOpen(true)
        // Defer the log clear until the first log_entries message so the clear
        // and the incoming history batch land in the same React render cycle,
        // avoiding a visible flash of empty content.
        pendingLogClear.current = true
        // Refresh all data immediately — initial fetches may have failed if the
        // backend was not yet up when the frontend started.
        void dispatch(fetchCruiseThunk())
        void dispatch(fetchModesThunk())
        void dispatch(fetchLoggersThunk())
      }

      ws.onmessage = (event: MessageEvent) => {
        if (!isCurrent()) return
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string
            cds_connected?: boolean
            reporting?: boolean
            data?:
              | Record<string, LoggerStatus>
              | Record<string, LoggerActivityRecord>
              | LogEntry[]
          }
          if (msg.type === "update") {
            void dispatch(fetchModesThunk())
            void dispatch(fetchLoggersThunk())
          } else if (msg.type === "status") {
            setCdsConnected(msg.cds_connected ?? null)
          } else if (msg.type === "manager_status") {
            dispatch(setManagerReporting(msg.reporting ?? null))
          } else if (msg.type === "logger_status" && msg.data) {
            dispatch(
              setLoggerStatuses(msg.data as Record<string, LoggerStatus>),
            )
          } else if (msg.type === "logger_activity" && msg.data) {
            dispatch(
              setLoggerActivity(
                msg.data as Record<string, LoggerActivityRecord>,
              ),
            )
          } else if (msg.type === "log_entries" && msg.data) {
            if (pendingLogClear.current) {
              pendingLogClear.current = false
              dispatch(clearLogEntries())
            }
            dispatch(addLogEntries(msg.data as LogEntry[]))
          }
        } catch {
          // ignore unparseable messages
        }
      }

      ws.onerror = () => {
        ws.close()
      }

      ws.onclose = () => {
        if (!isCurrent()) return
        wsRef.current = null
        // Activity can't be kept up to date without the socket, so show none
        // rather than let it look current until it expires.
        dispatch(clearLoggerActivity())
        // Nor can logger_manager be heard: unknown until the backend says
        dispatch(setManagerReporting(null))
        if (!unmounted.current) {
          setWsOpen(false)
          setCdsConnected(null)
          setConnecting(false)
          retryTimer.current = setTimeout(connect, retryDelay)
          retryDelay = Math.min(retryDelay * 2, 30_000)
        }
      }
    }

    // When the tab comes back into view, the window regains focus or the
    // network returns, retry at once instead of waiting out the backoff,
    // which can have grown to 30s (and browsers throttle timers in hidden
    // tabs further still). A socket that is open or still connecting is left
    // alone.
    function reconnectNow() {
      if (unmounted.current || wsRef.current) return
      retryDelay = 1_000
      connect()
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") reconnectNow()
    }
    window.addEventListener("online", reconnectNow)
    window.addEventListener("focus", reconnectNow)
    document.addEventListener("visibilitychange", onVisibilityChange)

    // Forget the activity of loggers that have stopped reporting it, so a
    // logger that stops doesn't look alive.
    const expiryTimer = setInterval(() => {
      dispatch(expireLoggerActivity(Date.now()))
    }, ACTIVITY_EXPIRY_CHECK_MS)

    connect()

    return () => {
      unmounted.current = true
      clearInterval(expiryTimer)
      window.removeEventListener("online", reconnectNow)
      window.removeEventListener("focus", reconnectNow)
      document.removeEventListener("visibilitychange", onVisibilityChange)
      if (retryTimer.current) clearTimeout(retryTimer.current)
      retryTimer.current = null
      // Detach before closing so this socket's late close event is ignored.
      const ws = wsRef.current
      wsRef.current = null
      ws?.close()
    }
  }, [dispatch])

  let status: WSStatus = "connected"
  if (connecting) status = "connecting"
  else if (!wsOpen) status = "disconnected"
  else if (cdsConnected === false) status = "degraded"

  useEffect(() => {
    dispatch(setWsStatus(status))
  }, [status, dispatch])
}
