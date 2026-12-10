import { afterEach, describe, expect, it, vi } from "vitest"
import { makeStore } from "../../app/store"
import { fetchAuthFeaturesThunk } from "./authFeaturesSlice"

const respond = (body: unknown, status = 200) =>
  vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  )

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("authFeatures", () => {
  it("starts with everything off", () => {
    expect(makeStore().getState().authFeatures).toEqual({
      self_register: false,
      password_reset: false,
      status: "idle",
    })
  })

  it("loads the features from GET /auth/features", async () => {
    const fetchMock = respond({ self_register: true, password_reset: false })
    vi.stubGlobal("fetch", fetchMock)
    const store = makeStore()

    await store.dispatch(fetchAuthFeaturesThunk())

    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(
      /\/api\/v1\/auth\/features$/,
    )
    expect(store.getState().authFeatures).toEqual({
      self_register: true,
      password_reset: false,
      status: "loaded",
    })
  })

  it("is loading while the request is in flight", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => undefined)),
    )
    const store = makeStore()
    void store.dispatch(fetchAuthFeaturesThunk())
    expect(store.getState().authFeatures.status).toBe("loading")
  })

  it("treats anything but an explicit true as off", async () => {
    vi.stubGlobal(
      "fetch",
      respond({ self_register: "true", password_reset: 1 }),
    )
    const store = makeStore()
    await store.dispatch(fetchAuthFeaturesThunk())
    expect(store.getState().authFeatures).toMatchObject({
      self_register: false,
      password_reset: false,
    })
  })

  it("keeps everything off when the backend returns an error", async () => {
    vi.stubGlobal("fetch", respond({ detail: "Not Found" }, 404))
    const store = makeStore()
    await store.dispatch(fetchAuthFeaturesThunk())
    expect(store.getState().authFeatures).toEqual({
      self_register: false,
      password_reset: false,
      status: "failed",
    })
  })

  it("keeps everything off when the request fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")))
    const store = makeStore()
    await store.dispatch(fetchAuthFeaturesThunk())
    expect(store.getState().authFeatures).toEqual({
      self_register: false,
      password_reset: false,
      status: "failed",
    })
  })
})
