import { act, fireEvent, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { makeStore } from "../app/store"
import { loginThunk } from "../features/auth/authThunks"
import type { Cruise } from "../features/openrvdas/openrvdasThunks"
import { renderWithProviders } from "../utils/test-utils"
import { Dashboard } from "./Dashboard"

const cruise: Cruise = {
  cruise_id: "NBP1406",
  start: null,
  end: null,
  config_filename: null,
  config_file_changed: false,
}

// The file listing needs a login, as the backend's does: without a token it
// answers 401 "No authentication provided".
const fakeBackend = vi.fn((url: string, init?: RequestInit) => {
  const path = new URL(url).pathname.replace(/^\/api\/v1/, "")
  const authorized = new Headers(init?.headers).has("Authorization")
  const json = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }))
  if (path === "/configuration/files") {
    return authorized
      ? json({
          path: "",
          entries: [
            { name: "local", type: "dir", rel_path: "local", abs_path: null },
          ],
        })
      : json({ detail: "No authentication provided" }, 401)
  }
  if (path === "/cruise/") return json(cruise)
  return json([])
})

const fileRequests = () =>
  fakeBackend.mock.calls.filter(([url]) => url.includes("/configuration/files"))

beforeAll(() => {
  // jsdom doesn't implement showModal()
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false
    this.dispatchEvent(new Event("close"))
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  fakeBackend.mockClear()
})

describe("Dashboard Load config dialog", () => {
  it("lists files with the login it has when opened, not the one at page load", async () => {
    vi.stubGlobal("fetch", fakeBackend)
    // The page loads before the session is restored: no token yet.
    const initial = makeStore().getState()
    const { store } = renderWithProviders(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
      {
        preloadedState: {
          auth: { ...initial.auth, token: null },
          openrvdas: { ...initial.openrvdas, cruise, wsStatus: "connected" },
        },
      },
    )
    expect(fileRequests()).toEqual([])

    // The session is restored.
    act(() => {
      store.dispatch({
        type: loginThunk.fulfilled.type,
        payload: { token: "token" },
      })
    })
    fireEvent.click(screen.getByRole("button", { name: "Load config" }))

    expect(await screen.findByText("local")).toBeInTheDocument()
    expect(
      screen.queryByText("No authentication provided"),
    ).not.toBeInTheDocument()
    expect(fileRequests()).toHaveLength(1)
  })

  it("lists the files afresh each time the dialog is opened", async () => {
    vi.stubGlobal("fetch", fakeBackend)
    const initial = makeStore().getState()
    renderWithProviders(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
      {
        preloadedState: {
          auth: { ...initial.auth, token: "token" },
          openrvdas: { ...initial.openrvdas, cruise, wsStatus: "connected" },
        },
      },
    )

    fireEvent.click(screen.getByRole("button", { name: "Load config" }))
    await screen.findByText("local")
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    expect(screen.queryByText("local")).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Load config" }))
    await screen.findByText("local")
    expect(fileRequests()).toHaveLength(2)
  })
})
