import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { makeStore } from "../app/store"
import type { Logger, Mode } from "../features/openrvdas/openrvdasThunks"
import { renderWithProviders } from "../utils/test-utils"
import { LoggerDetailModal } from "./LoggerDetailModal"

const CONFIGS = ["gyr1-off", "gyr1-net", "gyr1-file/net"]

const logger = (active: string | null): Logger => ({
  id: "gyr1",
  configs: CONFIGS,
  active_config: active,
  running: active !== null,
})

const underway: Mode = {
  id: "underway",
  active: true,
  default: false,
  configs: ["gyr1-net"],
}

// Each config's text names the config, so the panel shows which one it holds.
const configResponse = (url: string) => {
  const name = decodeURIComponent(url.split("/configs/")[1] ?? "")
  return Promise.resolve(
    new Response(JSON.stringify({ config_json: JSON.stringify({ name }) }), {
      status: 200,
    }),
  )
}

const renderModal = (active: string | null) => {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => configResponse(url)),
  )
  const openrvdas = makeStore().getState().openrvdas
  renderWithProviders(<LoggerDetailModal loggerId="gyr1" onClose={vi.fn()} />, {
    preloadedState: {
      openrvdas: { ...openrvdas, loggers: [logger(active)], modes: [underway] },
    },
  })
}

const tab = (name: string) =>
  screen.getByRole("tab", { name: new RegExp(name) })
const panelText = () => screen.getByRole("tabpanel").textContent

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

describe("LoggerDetailModal config tabs", () => {
  it("has a tab per config, with the active one selected and shown", async () => {
    renderModal("gyr1-net")
    expect(screen.getAllByRole("tab").map(t => t.textContent)).toEqual([
      "gyr1-off",
      "gyr1-netActiveMode Default",
      "gyr1-file/net",
    ])
    expect(tab("gyr1-net")).toHaveAttribute("aria-selected", "true")
    expect(tab("gyr1-off")).toHaveAttribute("aria-selected", "false")
    expect(await screen.findByText(/name: gyr1-net/)).toBeInTheDocument()
  })

  it("shows the clicked config, and keeps its badges in its tab", async () => {
    renderModal("gyr1-net")
    await screen.findByText(/name: gyr1-net/)

    fireEvent.click(tab("gyr1-file/net"))

    expect(tab("gyr1-file/net")).toHaveAttribute("aria-selected", "true")
    expect(tab("gyr1-net")).toHaveAttribute("aria-selected", "false")
    expect(await screen.findByText(/name: gyr1-file\/net/)).toBeInTheDocument()
    expect(within(tab("gyr1-net")).getByText("Active")).toBeInTheDocument()
  })

  it("moves between tabs with the arrow keys, wrapping at the ends", async () => {
    renderModal("gyr1-off")
    await screen.findByText(/name: gyr1-off/)
    const tablist = screen.getByRole("tablist")

    fireEvent.keyDown(tablist, { key: "ArrowLeft" })
    expect(tab("gyr1-file/net")).toHaveAttribute("aria-selected", "true")
    expect(tab("gyr1-file/net")).toHaveFocus()

    fireEvent.keyDown(tablist, { key: "ArrowRight" })
    expect(tab("gyr1-off")).toHaveAttribute("aria-selected", "true")
    expect(await screen.findByText(/name: gyr1-off/)).toBeInTheDocument()
    expect(panelText()).not.toMatch(/gyr1-file/)
  })

  it("puts only the selected tab in the Tab order", () => {
    renderModal("gyr1-net")
    expect(
      screen.getAllByRole("tab").map(t => t.getAttribute("tabindex")),
    ).toEqual(["-1", "0", "-1"])
  })

  it("marks Active as a warning when it isn't the mode default", () => {
    renderModal("gyr1-off")
    const active = within(tab("gyr1-off")).getByText("Active")
    expect(active).toHaveClass("badge-warning")
    expect(active).toHaveAttribute(
      "title",
      "Not the underway mode default (gyr1-net)",
    )
    expect(
      within(tab("gyr1-net")).getByText("Mode Default"),
    ).toBeInTheDocument()
  })

  it("marks Active normally when it is the mode default", () => {
    renderModal("gyr1-net")
    const active = within(tab("gyr1-net")).getByText("Active")
    expect(active).toHaveClass("badge-primary")
    expect(active).not.toHaveAttribute("title")
  })
})

// A backend for applying configs: config text by name, the activate
// request (failing if `fail`), and the modes and loggers fetched after it,
// with the applied config now active.
const applyBackend = (fail = false) => {
  let active = "gyr1-net"
  return vi.fn((url: string, init?: RequestInit) => {
    const path = new URL(url).pathname.replace(/^\/api\/v1/, "")
    const json = (body: unknown, status = 200) =>
      Promise.resolve(new Response(JSON.stringify(body), { status }))
    const activate = /^\/configs\/(.+)\/activate$/.exec(path)
    if (activate && init?.method === "POST") {
      if (fail) return json({ detail: "nope" }, 500)
      active = decodeURIComponent(activate[1])
      return json({})
    }
    if (path === "/loggers/") return json([logger(active)])
    if (path === "/modes/") return json([underway])
    return configResponse(url)
  })
}

const renderForApply = (loggedIn: boolean, fail = false) => {
  const backend = applyBackend(fail)
  vi.stubGlobal("fetch", backend)
  const initial = makeStore().getState()
  renderWithProviders(<LoggerDetailModal loggerId="gyr1" onClose={vi.fn()} />, {
    preloadedState: {
      auth: { ...initial.auth, token: loggedIn ? "token" : null },
      openrvdas: {
        ...initial.openrvdas,
        loggers: [logger("gyr1-net")],
        modes: [underway],
        wsStatus: "connected",
      },
    },
  })
  return backend
}

const applyButton = () => screen.queryByRole("button", { name: /^Apply/ })

describe("LoggerDetailModal Apply button", () => {
  it("isn't offered for the active config", () => {
    renderForApply(true)
    expect(applyButton()).not.toBeInTheDocument()
  })

  it("isn't offered when logged out", () => {
    renderForApply(false)
    fireEvent.click(tab("gyr1-off"))
    expect(applyButton()).not.toBeInTheDocument()
  })

  it("applies the config shown, which then becomes active", async () => {
    const backend = renderForApply(true)
    fireEvent.click(tab("gyr1-off"))
    const button = screen.getByRole("button", { name: "Apply gyr1-off" })

    fireEvent.click(button)

    const activateCalls = backend.mock.calls.filter(([url]) =>
      url.includes("/activate"),
    )
    expect(activateCalls).toHaveLength(1)
    expect(activateCalls[0][0]).toMatch(/\/configs\/gyr1-off\/activate$/)
    expect(within(tab("gyr1-off")).getByText("Active")).toBeInTheDocument()
    await waitFor(
      () => {
        expect(applyButton()).not.toBeInTheDocument()
      },
      { timeout: 3000 },
    )
  })

  it("shows the error in the modal when applying fails", async () => {
    renderForApply(true, true)
    fireEvent.click(tab("gyr1-off"))
    fireEvent.click(screen.getByRole("button", { name: "Apply gyr1-off" }))

    expect(
      await screen.findByText("Failed to activate config"),
    ).toBeInTheDocument()
  })
})
