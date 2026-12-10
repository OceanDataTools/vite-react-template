// Session handling (issue #142): the access token lives only in memory, the
// session is restored from the HttpOnly refresh cookie, and concurrent 401s
// share one refresh.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { makeStore } from "../../app/store"
import { fetchWithAuth } from "../../utils/api"
import { initialState } from "./authSlice"
import { loginThunk, logoutThunk, restoreSessionThunk } from "./authThunks"

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status })

const pathOf = (call: unknown[]) => new URL(call[0] as string).pathname

const storeWithToken = (token: string | null) =>
  makeStore({ auth: { ...initialState, token, status: "ready" } })

let setItem: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  setItem = vi.spyOn(Storage.prototype, "setItem")
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("restoreSessionThunk", () => {
  it("logs in from the refresh cookie", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        json({ access_token: "restored", token_type: "bearer" }),
      )
    vi.stubGlobal("fetch", fetchMock)
    const store = makeStore()
    expect(store.getState().auth.status).toBe("restoring")

    await store.dispatch(restoreSessionThunk())

    expect(store.getState().auth.token).toBe("restored")
    expect(store.getState().auth.status).toBe("ready")
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(new URL(url).pathname).toBe("/api/v1/auth/refresh")
    expect(init.credentials).toBe("include")
  })

  it("ends logged out, and ready, without a valid cookie", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(json({ detail: "missing" }, 401)),
    )
    const store = makeStore()

    await store.dispatch(restoreSessionThunk())

    expect(store.getState().auth.token).toBeNull()
    expect(store.getState().auth.status).toBe("ready")
  })

  it("ends ready when the server can't be reached", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")))
    const store = makeStore()

    await store.dispatch(restoreSessionThunk())

    expect(store.getState().auth.status).toBe("ready")
    expect(store.getState().auth.token).toBeNull()
  })

  it("removes a token left in localStorage by an older version", async () => {
    localStorage.setItem("token", "old-access-token")
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({}, 401)))

    await makeStore().dispatch(restoreSessionThunk())

    expect(localStorage.getItem("token")).toBeNull()
  })
})

describe("no auth data in web storage", () => {
  it("login and refresh keep the token in memory only", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation(() =>
          Promise.resolve(
            json({ access_token: "fresh", token_type: "bearer" }),
          ),
        ),
    )
    const store = makeStore()

    await store.dispatch(loginThunk({ username: "u", password: "p" }))
    await store.dispatch(restoreSessionThunk())

    expect(store.getState().auth.token).toBe("fresh")
    expect(setItem).not.toHaveBeenCalled()
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })

  it("the store doesn't start from a stored token", () => {
    localStorage.setItem("token", "old-access-token")
    expect(makeStore().getState().auth.token).toBeNull()
  })
})

describe("fetchWithAuth", () => {
  it("shares one refresh between concurrent 401s, then retries each", async () => {
    let refreshes = 0
    const fetchMock = vi.fn((url: string, init: RequestInit) => {
      const path = new URL(url).pathname
      if (path === "/api/v1/auth/refresh") {
        refreshes += 1
        // Resolve later, so all three 401s arrive while it's in flight.
        return new Promise<Response>(resolve =>
          setTimeout(() => {
            resolve(json({ access_token: "new-token" }))
          }, 10),
        )
      }
      const auth = (init.headers as Record<string, string>).Authorization
      return Promise.resolve(
        auth === "Bearer new-token" ? json({ path }) : json({}, 401),
      )
    })
    vi.stubGlobal("fetch", fetchMock)
    const store = storeWithToken("expired-token")

    const responses = await Promise.all(
      ["/a", "/b", "/c"].map(p => fetchWithAuth(p, {}, store)),
    )

    expect(refreshes).toBe(1)
    expect(responses.map(r => r.status)).toEqual([200, 200, 200])
    expect(store.getState().auth.token).toBe("new-token")
  })

  it("doesn't refresh again when another request already did", async () => {
    const store = storeWithToken("expired-token")
    const fetchMock = vi.fn((_url: string, init: RequestInit) => {
      const auth = (init.headers as Record<string, string>).Authorization
      if (auth === "Bearer expired-token") {
        // While this request was in flight, another one refreshed.
        store.dispatch({
          type: "auth/refresh/fulfilled",
          payload: { token: "new-token" },
        })
        return Promise.resolve(json({}, 401))
      }
      return Promise.resolve(json({ ok: true }))
    })
    vi.stubGlobal("fetch", fetchMock)

    const res = await fetchWithAuth("/a", {}, store)

    expect(res.status).toBe(200)
    expect(fetchMock.mock.calls.map(pathOf)).not.toContain(
      "/api/v1/auth/refresh",
    )
  })

  it("logs out when the refresh fails", async () => {
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve(
        new URL(url).pathname === "/api/v1/auth/logout"
          ? json({ msg: "ok" })
          : json({}, 401),
      ),
    )
    vi.stubGlobal("fetch", fetchMock)
    const store = storeWithToken("expired-token")

    await expect(fetchWithAuth("/a", {}, store)).rejects.toThrow(/Logged out/)
    await vi.waitFor(() => {
      expect(store.getState().auth.token).toBeNull()
    })
    expect(fetchMock.mock.calls.map(pathOf)).toContain("/api/v1/auth/logout")
  })
})

describe("logoutThunk", () => {
  it("calls the server without needing an access token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ msg: "ok" }))
    vi.stubGlobal("fetch", fetchMock)
    const store = storeWithToken("token")

    await store.dispatch(logoutThunk())

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(new URL(url).pathname).toBe("/api/v1/auth/logout")
    expect(init.credentials).toBe("include")
    expect(init.headers).toBeUndefined()
    expect(store.getState().auth.token).toBeNull()
  })

  it("clears the session even when the server can't be reached", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")))
    const store = storeWithToken("token")

    await store.dispatch(logoutThunk())

    expect(store.getState().auth.token).toBeNull()
  })

  it("tells other tabs", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ msg: "ok" })))
    const otherTab = new BroadcastChannel("auth")
    const received = new Promise(resolve => {
      otherTab.onmessage = (event: MessageEvent) => {
        resolve(event.data)
      }
    })

    await storeWithToken("token").dispatch(logoutThunk())

    await expect(received).resolves.toBe("logout")
    otherTab.close()
  })
})
