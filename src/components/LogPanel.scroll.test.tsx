import { act, fireEvent, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { makeStore } from "../app/store"
import type { LogEntry } from "../features/openrvdas/openrvdasSlice"
import { renderWithProviders } from "../utils/test-utils"
import { LogPanel } from "./LogPanel"

// jsdom has no layout and no ResizeObserver. This stand-in records each
// observer so a test can report a size change, as the browser would.
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = []
  constructor(private readonly callback: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this)
  }
  observe() {
    // Sizes are reported by resizeAll().
  }
  disconnect() {
    FakeResizeObserver.instances = FakeResizeObserver.instances.filter(
      o => o !== this,
    )
  }
  static resizeAll() {
    for (const o of FakeResizeObserver.instances) {
      o.callback([], o as unknown as ResizeObserver)
    }
  }
}

const entries: LogEntry[] = Array.from({ length: 20 }, (_, i) => ({
  source: "gyr1",
  timestamp: 1_766_995_200 + i,
  levelname: "INFO",
  levelno: 20,
  message: `message ${String(i)}`,
}))

// The scroll area is 100px tall; its content grows to `height`.
const setLayout = (el: HTMLElement, height: number) => {
  Object.defineProperty(el, "clientHeight", {
    configurable: true,
    value: 100,
  })
  Object.defineProperty(el, "scrollHeight", {
    configurable: true,
    value: height,
  })
}

const renderPanel = () => {
  const initial = makeStore().getState()
  renderWithProviders(
    <MemoryRouter>
      <LogPanel />
    </MemoryRouter>,
    {
      preloadedState: {
        openrvdas: { ...initial.openrvdas, logEntries: entries },
      },
    },
  )
  const area = screen.getByText("message 0").closest(".overflow-y-auto")
  if (!(area instanceof HTMLElement)) throw new Error("no scroll area")
  return area
}

beforeEach(() => {
  FakeResizeObserver.instances = []
  vi.stubGlobal("ResizeObserver", FakeResizeObserver)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("LogPanel scrolling", () => {
  it("stays on the newest message when the layout grows", () => {
    const area = renderPanel()
    setLayout(area, 600)
    area.scrollTop = 500 // at the bottom
    fireEvent.scroll(area)

    // A larger font: the content is taller, and no message has arrived.
    setLayout(area, 900)
    act(() => {
      FakeResizeObserver.resizeAll()
    })

    expect(area.scrollTop).toBe(900)
  })

  it("leaves the view alone when the user has scrolled up", () => {
    const area = renderPanel()
    setLayout(area, 600)
    area.scrollTop = 200 // reading older messages
    fireEvent.scroll(area)

    setLayout(area, 900)
    act(() => {
      FakeResizeObserver.resizeAll()
    })

    expect(area.scrollTop).toBe(200)
    expect(
      screen.getByRole("button", { name: /scroll to bottom/ }),
    ).toBeInTheDocument()
  })
})
