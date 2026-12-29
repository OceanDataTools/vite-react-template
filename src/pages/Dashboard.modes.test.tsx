import { fireEvent, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { makeStore } from "../app/store"
import type { RootState } from "../app/store"
import type {
  Cruise,
  Logger,
  Mode,
} from "../features/openrvdas/openrvdasThunks"
import { renderWithProviders } from "../utils/test-utils"
import { Dashboard } from "./Dashboard"

const cruise: Cruise = {
  cruise_id: "NBP1406",
  start: null,
  end: null,
  config_filename: null,
  config_file_changed: false,
}
// "underway" is active. Whether gyr1 runs gyr1-net decides whether a logger
// is off the mode's configs.
const modes: Mode[] = [
  { id: "off", active: false, default: true, configs: ["gyr1-off"] },
  { id: "underway", active: true, default: false, configs: ["gyr1-net"] },
]
const loggers = (active: string): Logger[] => [
  {
    id: "gyr1",
    configs: ["gyr1-off", "gyr1-net"],
    active_config: active,
    running: true,
  },
]

type Options = {
  loggedIn?: boolean
  wsStatus?: RootState["openrvdas"]["wsStatus"]
  activating?: boolean
  gyr1Active?: string
}

// The Dashboard fetches the cruise, modes and loggers on mount; answer with
// the same data the store starts with. Anything else (the config file
// browser's folder listing) gets an empty listing.
const renderDashboard = ({
  loggedIn = true,
  wsStatus = "connected",
  activating = false,
  gyr1Active = "gyr1-net",
}: Options = {}) => {
  const body: Record<string, unknown> = {
    "/cruise/": cruise,
    "/modes/": modes,
    "/loggers/": loggers(gyr1Active),
  }
  const fetchMock = vi.fn((url: string) => {
    const path = new URL(url).pathname.replace(/^\/api\/v1/, "")
    return Promise.resolve(
      new Response(JSON.stringify(body[path] ?? { path: "", entries: [] }), {
        status: 200,
      }),
    )
  })
  vi.stubGlobal("fetch", fetchMock)

  const initial = makeStore().getState()
  renderWithProviders(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>,
    {
      preloadedState: {
        auth: { ...initial.auth, token: loggedIn ? "token" : null },
        openrvdas: {
          ...initial.openrvdas,
          cruise,
          modes: modes,
          loggers: loggers(gyr1Active),
          wsStatus,
          activatingCount: activating ? 1 : 0,
        },
      },
    },
  )
  return fetchMock
}

const modeButton = (id: string) =>
  screen.getByRole("button", { name: new RegExp(`^\\W*${id}`) })
const activateRequests = (fetchMock: ReturnType<typeof renderDashboard>) =>
  fetchMock.mock.calls.filter(([url]) => url.includes("/activate"))

beforeAll(() => {
  // jsdom doesn't implement showModal()
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("Dashboard mode buttons", () => {
  it("marks the active mode pressed, not disabled, when logged in", () => {
    renderDashboard()
    expect(modeButton("underway")).toHaveAttribute("aria-pressed", "true")
    expect(modeButton("underway")).toBeEnabled()
    expect(modeButton("underway")).toHaveClass("btn-primary")
    expect(modeButton("off")).toHaveAttribute("aria-pressed", "false")
    expect(modeButton("off")).toBeEnabled()
  })

  it("does nothing when the active mode is clicked", () => {
    const fetchMock = renderDashboard()
    fireEvent.click(modeButton("underway"))
    expect(activateRequests(fetchMock)).toEqual([])
    expect(modeButton("underway")).toHaveAttribute("aria-pressed", "true")
  })

  it("re-activates the active mode when a logger is off its config", () => {
    const fetchMock = renderDashboard({ gyr1Active: "gyr1-off" })
    fireEvent.click(modeButton("underway"))
    expect(activateRequests(fetchMock)).toHaveLength(1)
  })

  it("keeps the active mode coloured, but inert, when logged out", () => {
    const fetchMock = renderDashboard({ loggedIn: false })
    const active = modeButton("underway")
    expect(active).toBeEnabled()
    expect(active).not.toHaveAttribute("aria-disabled")
    expect(active).toHaveAttribute("aria-pressed", "true")
    expect(active).toHaveAttribute("title", "Log in to change mode")
    expect(modeButton("off")).toBeDisabled()

    fireEvent.click(active)
    expect(activateRequests(fetchMock)).toEqual([])
  })

  it("keeps the active mode coloured while a change is in progress", () => {
    renderDashboard({ activating: true })
    expect(modeButton("underway")).toBeEnabled()
    expect(modeButton("off")).toBeDisabled()
  })

  it("greys every mode button when the backend is disconnected", () => {
    renderDashboard({ wsStatus: "disconnected" })
    expect(modeButton("underway")).toBeDisabled()
    expect(modeButton("off")).toBeDisabled()
  })
})
