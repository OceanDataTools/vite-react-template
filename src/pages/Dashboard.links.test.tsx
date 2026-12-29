import type { JSX } from "react"
import { fireEvent, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { makeStore } from "../app/store"
import { LoggerStatusPanel } from "../components/LoggerStatusPanel"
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
  config_filename: "/opt/openrvdas/local/ship/cruise.yaml",
  config_file_changed: false,
}
const loggers: Logger[] = [
  {
    id: "gyr1",
    configs: ["gyr1-off", "gyr1-net"],
    active_config: "gyr1-net",
    running: true,
  },
  {
    id: "s330",
    configs: ["s330-off", "s330-net"],
    active_config: "s330-net",
    running: true,
  },
]
const modes: Mode[] = [
  {
    id: "underway",
    active: true,
    default: true,
    configs: ["gyr1-net", "s330-net"],
  },
]

// Answers the page's own requests with the same data the store starts with.
const backend = vi.fn((url: string) => {
  const path = new URL(url).pathname.replace(/^\/api\/v1/, "")
  const body: Record<string, unknown> = {
    "/cruise/": cruise,
    "/modes/": modes,
    "/loggers/": loggers,
  }
  return Promise.resolve(
    new Response(
      JSON.stringify(
        body[path] ?? { config_json: "{}", path: "", entries: [] },
      ),
      { status: 200 },
    ),
  )
})

const render = (ui: JSX.Element, loggedIn = true) => {
  vi.stubGlobal("fetch", backend)
  const initial = makeStore().getState()
  renderWithProviders(<MemoryRouter>{ui}</MemoryRouter>, {
    preloadedState: {
      auth: { ...initial.auth, token: loggedIn ? "token" : null },
      openrvdas: {
        ...initial.openrvdas,
        cruise,
        loggers,
        modes,
        wsStatus: "connected",
        // s330's last message was an error; gyr1 has been quiet.
        loggerLastLevel: { s330: { levelname: "ERROR", levelno: 40 } },
      },
    },
  })
}

const nameButton = (id: string) => screen.getByRole("button", { name: id })
const warningIcon = (el: HTMLElement) =>
  el.querySelector('[data-icon="triangle-exclamation"]')
const detailHeading = (id: string) =>
  screen.queryByRole("heading", { level: 3, name: id })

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
  backend.mockClear()
})

describe("Dashboard Loggers card", () => {
  it("opens a logger's detail from its name", () => {
    render(<Dashboard />)
    expect(detailHeading("gyr1")).toBeNull()
    fireEvent.click(nameButton("gyr1"))
    expect(detailHeading("gyr1")).toBeInTheDocument()
  })

  it("shows a warning icon after the name only when there's a warning", () => {
    render(<Dashboard />)
    expect(warningIcon(nameButton("gyr1"))).toBeNull()
    expect(warningIcon(nameButton("s330"))).toHaveClass("text-error")
    expect(document.querySelector('[data-icon="circle-info"]')).toBeNull()
  })
})

describe("Dashboard config filename", () => {
  it("is a link to the processed config when logged in", () => {
    render(<Dashboard />)
    expect(
      screen.getByRole("button", { name: "local/ship/cruise.yaml" }),
    ).toHaveAttribute("title", "View processed config")
  })

  it("is plain text when logged out", () => {
    render(<Dashboard />, false)
    expect(screen.getByText("local/ship/cruise.yaml").tagName).toBe("SPAN")
    expect(
      screen.queryByRole("button", { name: "local/ship/cruise.yaml" }),
    ).toBeNull()
  })
})

describe("Status page tiles", () => {
  it("open a logger's detail from its name, which is a real button", () => {
    render(<LoggerStatusPanel />)
    const button = nameButton("gyr1")
    expect(button.tagName).toBe("BUTTON")
    fireEvent.click(button)
    expect(detailHeading("gyr1")).toBeInTheDocument()
  })

  it("show the warning icon after the name only when there's a warning", () => {
    render(<LoggerStatusPanel />)
    expect(warningIcon(nameButton("gyr1"))).toBeNull()
    expect(warningIcon(nameButton("s330"))).toHaveClass("text-error")
    expect(document.querySelector('[data-icon="circle-info"]')).toBeNull()
  })
})
