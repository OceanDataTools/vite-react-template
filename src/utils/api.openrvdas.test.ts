// openrvdas-only: fetchWithAuth without a token sends the request
// unauthenticated (OpenRVDAS's read-only endpoints are public), where the
// template throws "Missing access token". Kept through template syncs.
import { afterEach, describe, expect, it, vi } from "vitest"
import { makeStore } from "../app/store"
import { initialState } from "../features/auth/authSlice"
import { fetchWithAuth } from "./api"

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("fetchWithAuth without a token", () => {
  it("sends the request without an Authorization header", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("[]", { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)
    const store = makeStore({
      auth: { ...initialState, token: null, status: "ready" },
    })

    const res = await fetchWithAuth("/modes/", {}, store)

    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(new URL(url).pathname).toBe("/api/v1/modes/")
    expect(init.headers).not.toHaveProperty("Authorization")
  })

  it("doesn't try to refresh or log out on a 401", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response("{}", { status: 401 }))
    vi.stubGlobal("fetch", fetchMock)
    const store = makeStore({
      auth: { ...initialState, token: null, status: "ready" },
    })

    const res = await fetchWithAuth("/loggers/", {}, store)

    expect(res.status).toBe(401)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
