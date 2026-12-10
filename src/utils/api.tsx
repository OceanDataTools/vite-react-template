import type { AppDispatch, RootState } from "../app/store"
import { logoutThunk, refreshSession } from "../features/auth/authThunks"
import { AppConfig } from "../config"

export function apiUrl(path: string): string {
  const base = AppConfig.apiBaseUrl || window.location.origin
  return `${base}/api/v1${path.startsWith("/") ? path : `/${path}`}`
}

/**
 * fetch() with the in-memory access token.
 *
 * On a 401 it refreshes the access token once (sharing the refresh with any
 * other request that got 401 at the same time) and retries; if that fails,
 * the user is logged out.
 */
export async function fetchWithAuth(
  path: string,
  options: RequestInit = {},
  thunkAPI: { dispatch: AppDispatch; getState: () => RootState },
  alreadyRefreshed = false,
): Promise<Response> {
  const { dispatch, getState } = thunkAPI
  const url = apiUrl(path)

  const token = getState().auth.token
  if (!token) throw new Error("Missing access token")

  const response = await fetch(url, {
    ...options,
    credentials: "include",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(typeof options.headers === "object" &&
      !(options.headers instanceof Headers)
        ? options.headers
        : {}),
    },
  })

  if (response.status !== 401) return response

  if (alreadyRefreshed) {
    void dispatch(logoutThunk())
    throw new Error("Token refresh failed after retry. Logged out.")
  }

  // Another request may already have refreshed while this one was in flight:
  // then just retry with the newer token instead of refreshing again.
  const current = getState().auth.token
  const refreshed =
    (current !== null && current !== token) || (await refreshSession(dispatch))

  if (!refreshed || !getState().auth.token) {
    void dispatch(logoutThunk())
    throw new Error("Token refresh failed. Logged out.")
  }

  // Retry the original request only once.
  return fetchWithAuth(path, options, thunkAPI, true)
}
