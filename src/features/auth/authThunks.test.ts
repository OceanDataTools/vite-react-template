import { afterEach, describe, expect, it, vi } from "vitest"
import { makeStore } from "../../app/store"
import { checkEmailAvailabilityThunk } from "./authThunks"

afterEach(() => {
  vi.unstubAllGlobals()
})

const loggedIn = () =>
  makeStore({
    auth: {
      token: "access-token",
      user: null,
      loading: false,
      error: null,
      status: "ready",
    },
  })

describe("checkEmailAvailabilityThunk", () => {
  it("sends the access token, since the backend requires a login", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ available: true }), { status: 200 }),
      )
    vi.stubGlobal("fetch", fetchMock)

    const result = await loggedIn()
      .dispatch(checkEmailAvailabilityThunk("new@example.org"))
      .unwrap()

    expect(result).toEqual({ available: true })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toMatch(
      /\/api\/v1\/users\/available\?email=new%40example\.org$/,
    )
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer access-token",
    )
  })

  it("rejects when the server returns an error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("oops", { status: 500 })),
    )
    await expect(
      loggedIn()
        .dispatch(checkEmailAvailabilityThunk("new@example.org"))
        .unwrap(),
    ).rejects.toBe("SERVER_ERROR")
  })
})
