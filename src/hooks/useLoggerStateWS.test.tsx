import { act, renderHook } from "@testing-library/react"
import type { PropsWithChildren } from "react"
import { Provider } from "react-redux"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { App } from "../App"
import { makeStore } from "../app/store"
import { renderWithProviders } from "../utils/test-utils"
import { useLoggerStateWS } from "./useLoggerStateWS"

class FakeWebSocket {
  static instances: FakeWebSocket[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  onclose: (() => void) | null = null
  url: string

  constructor(url: string) {
    this.url = url
    FakeWebSocket.instances.push(this)
  }

  close() {
    this.onclose?.()
  }

  open() {
    this.onopen?.()
  }

  send(msg: object) {
    this.onmessage?.({ data: JSON.stringify(msg) })
  }
}

const logEntry = {
  source: "logger_manager",
  timestamp: 1,
  levelname: "INFO",
  levelno: 20,
  message: "hello",
}

describe("useLoggerStateWS", () => {
  beforeEach(() => {
    FakeWebSocket.instances = []
    vi.stubGlobal("WebSocket", FakeWebSocket)
    // Thunks dispatched on open hit the backend; keep them pending.
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<never>(() => undefined)),
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each(["/", "/logs", "/status"])("opens a single socket on %s", path => {
    window.history.pushState({}, "", path)

    renderWithProviders(<App />)

    expect(FakeWebSocket.instances).toHaveLength(1)
    expect(FakeWebSocket.instances[0].url).toMatch(/\/api\/v1\/updates\/ws$/)
  })

  it("stores each log entry once", () => {
    window.history.pushState({}, "", "/logs")

    const { store } = renderWithProviders(<App />)

    const liveEntry = { ...logEntry, timestamp: 2, message: "live" }

    // The server sends the history batch on connect, then broadcasts live
    // entries to every open connection.
    act(() => {
      for (const ws of FakeWebSocket.instances) {
        ws.open()
        ws.send({ type: "log_entries", data: [logEntry] })
      }
      for (const ws of FakeWebSocket.instances) {
        ws.send({ type: "log_entries", data: [liveEntry] })
      }
    })

    expect(store.getState().openrvdas.logEntries).toEqual([logEntry, liveEntry])
  })

  it("publishes connection status to the store", () => {
    const store = makeStore()
    const wrapper = ({ children }: PropsWithChildren) => (
      <Provider store={store}>{children}</Provider>
    )
    renderHook(
      () => {
        useLoggerStateWS()
      },
      { wrapper },
    )
    const [ws] = FakeWebSocket.instances
    const status = () => store.getState().openrvdas.wsStatus

    expect(status()).toBe("connecting")

    act(() => {
      ws.open()
    })
    expect(status()).toBe("connected")

    act(() => {
      ws.send({ type: "status", cds_connected: false })
    })
    expect(status()).toBe("degraded")

    act(() => {
      ws.close()
    })
    expect(status()).toBe("disconnected")
  })

  function renderHookWithStore(strict = false) {
    const store = makeStore()
    const wrapper = ({ children }: PropsWithChildren) => (
      <Provider store={store}>{children}</Provider>
    )
    renderHook(
      () => {
        useLoggerStateWS()
      },
      { wrapper, reactStrictMode: strict },
    )
    return () => store.getState().openrvdas.wsStatus
  }

  it("ignores a late close from a socket it has replaced", () => {
    vi.useFakeTimers()
    try {
      // StrictMode mounts, unmounts and remounts: the first socket is
      // abandoned and a second one opened.
      const status = renderHookWithStore(true)
      expect(FakeWebSocket.instances).toHaveLength(2)
      const [stale, live] = FakeWebSocket.instances

      act(() => {
        live.open()
      })
      expect(status()).toBe("connected")

      // The abandoned socket's close event arrives late.
      act(() => {
        stale.onclose?.()
        vi.advanceTimersByTime(60_000)
      })
      expect(status()).toBe("connected")
      expect(FakeWebSocket.instances).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it("reconnects at once on focus instead of waiting out the backoff", () => {
    vi.useFakeTimers()
    try {
      const status = renderHookWithStore()
      const [first] = FakeWebSocket.instances

      act(() => {
        first.close()
      })
      expect(status()).toBe("disconnected")
      expect(FakeWebSocket.instances).toHaveLength(1)

      act(() => {
        window.dispatchEvent(new Event("focus"))
      })
      expect(FakeWebSocket.instances).toHaveLength(2)
      act(() => {
        FakeWebSocket.instances[1].open()
      })
      expect(status()).toBe("connected")

      // The retry scheduled by the close was cancelled, and focusing a
      // connected page doesn't open another socket.
      act(() => {
        vi.advanceTimersByTime(60_000)
        window.dispatchEvent(new Event("focus"))
      })
      expect(FakeWebSocket.instances).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it("keeps activity while it arrives, and forgets it when it stops", () => {
    vi.useFakeTimers()
    try {
      const store = makeStore()
      const wrapper = ({ children }: PropsWithChildren) => (
        <Provider store={store}>{children}</Provider>
      )
      renderHook(
        () => {
          useLoggerStateWS()
        },
        { wrapper },
      )
      const [ws] = FakeWebSocket.instances
      const activity = () => store.getState().openrvdas.loggerActivity
      const record = (records: number) => ({
        records,
        seconds_since_data: 0.2,
        deadman_seconds: 10,
        stale: false,
        age: 0.1,
      })

      act(() => {
        ws.open()
        ws.send({
          type: "logger_activity",
          data: { gyr1: record(1), s330: record(5) },
        })
      })
      expect(activity().gyr1.records).toBe(1)
      expect(activity().s330.records).toBe(5)

      // gyr1 keeps reporting; s330 stops, and is gone after more than
      // ACTIVITY_EXPIRY_MS (5 s)
      for (let i = 2; i <= 7; i++) {
        act(() => {
          vi.advanceTimersByTime(1_000)
          ws.send({ type: "logger_activity", data: { gyr1: record(i) } })
        })
      }
      expect(activity().gyr1.records).toBe(7)
      expect(activity().s330).toBeUndefined()

      // Without the socket, nothing is current
      act(() => {
        ws.close()
      })
      expect(activity()).toEqual({})
    } finally {
      vi.useRealTimers()
    }
  })

  it("tracks whether logger_manager is reporting, and replaces status snapshots", () => {
    const store = makeStore()
    const wrapper = ({ children }: PropsWithChildren) => (
      <Provider store={store}>{children}</Provider>
    )
    renderHook(
      () => {
        useLoggerStateWS()
      },
      { wrapper },
    )
    const [ws] = FakeWebSocket.instances
    const state = () => store.getState().openrvdas
    const running = (config: string) => ({ status: "RUNNING", config })

    expect(state().managerReporting).toBeNull()
    act(() => {
      ws.open()
      ws.send({ type: "manager_status", reporting: true, age: 0.2 })
      ws.send({
        type: "logger_status",
        data: { gyr1: running("gyr1->on"), s330: running("s330->on") },
        age: 0.2,
      })
    })
    expect(state().managerReporting).toBe(true)
    expect(Object.keys(state().loggerStatuses)).toEqual(["gyr1", "s330"])

    // A logger missing from the next snapshot has been removed
    act(() => {
      ws.send({
        type: "logger_status",
        data: { gyr1: running("gyr1->on") },
        age: 0.1,
      })
    })
    expect(Object.keys(state().loggerStatuses)).toEqual(["gyr1"])

    act(() => {
      ws.send({ type: "manager_status", reporting: false, age: 6 })
    })
    expect(state().managerReporting).toBe(false)

    // Unknown again without the socket
    act(() => {
      ws.close()
    })
    expect(state().managerReporting).toBeNull()
  })
})
