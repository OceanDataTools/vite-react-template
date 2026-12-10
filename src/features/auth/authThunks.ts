import { createAsyncThunk } from "@reduxjs/toolkit"
import { apiUrl, fetchWithAuth } from "../../utils/api"
import type { RootState, AppDispatch } from "../../app/store"
import { announceLogout } from "./sessionSync"

export type User = {
  id?: string
  username: string
  full_name: string | null
  email: string
  roles?: string[]
}

// REGISTER - no token passed
export const registerUserThunk = createAsyncThunk<
  User,
  {
    username: string
    full_name: string
    email: string
    password: string
  }
>(
  "auth/register",
  async ({ username, full_name, email, password }, { rejectWithValue }) => {
    try {
      const formData = new URLSearchParams()
      formData.append("username", username)
      formData.append("full_name", full_name)
      formData.append("email", email)
      formData.append("password", password)

      const res = await fetch(apiUrl("/auth/register"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, full_name, email, password }),
      })

      if (!res.ok) {
        const errorText = await res.text()
        throw new Error(errorText || "Failed to register new user")
      }

      // const data = await res.json()
      const data = (await res.json()) as User

      // await dispatch(fetchUserProfileThunk());

      return data
    } catch (err) {
      if (err instanceof Error) {
        return rejectWithValue(err.message || "Registration failed")
      }
      return rejectWithValue("Unknown error")
    }
  },
)

// LOGIN - token fetching does NOT use fetchWithAuth because no token yet
export const loginThunk = createAsyncThunk<
  { token: string },
  { username: string; password: string },
  { dispatch: AppDispatch; rejectValue: string }
>("auth/login", async ({ username, password }, { rejectWithValue }) => {
  try {
    const formData = new URLSearchParams()
    formData.append("username", username)
    formData.append("password", password)

    const res = await fetch(apiUrl("/auth/token"), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData.toString(),
      credentials: "include",
    })

    if (!res.ok) throw new Error("Invalid credentials")

    const data = (await res.json()) as { access_token: string }

    // The profile is fetched by App once the token is in the store.
    return { token: data.access_token }
  } catch (err) {
    return rejectWithValue(err instanceof Error ? err.message : "Login failed")
  }
})

// REFRESH TOKEN - no token passed in; the browser sends the HttpOnly refresh
// cookie. Each refresh replaces that cookie (the backend rotates it), so
// dispatch it through refreshSession(), which never runs two at once.

export const refreshTokenThunk = createAsyncThunk<
  { token: string },
  undefined,
  { dispatch: AppDispatch; rejectValue: string }
>("auth/refresh", async (_, thunkAPI) => {
  try {
    const res = await fetch(apiUrl("/auth/refresh"), {
      method: "POST",
      credentials: "include",
    })

    if (!res.ok) throw new Error("Refresh failed")

    const data = (await res.json()) as { access_token: string }

    return { token: data.access_token }
  } catch (err) {
    return thunkAPI.rejectWithValue(
      err instanceof Error ? err.message : "Refresh failed",
    )
  }
})

let refreshInFlight: Promise<boolean> | null = null

/**
 * Refresh the access token, sharing one request between all callers.
 *
 * Several requests can get 401 at the same moment. Sending a refresh for each
 * would present the same refresh token several times, which the backend
 * treats as possible theft once its grace period has passed. Resolves true
 * when a new access token is in the store.
 */
export function refreshSession(dispatch: AppDispatch): Promise<boolean> {
  refreshInFlight ??= dispatch(refreshTokenThunk())
    .then(result => result.meta.requestStatus === "fulfilled")
    .finally(() => {
      refreshInFlight = null
    })
  return refreshInFlight
}

// RESTORE SESSION - on startup, turn the refresh cookie (if any) back into an
// access token. Always fulfils; auth.status becomes "ready" either way.

export const restoreSessionThunk = createAsyncThunk<
  boolean,
  undefined,
  { dispatch: AppDispatch }
>("auth/restoreSession", async (_, { dispatch }) => {
  // Versions before 2.0 kept the access token in localStorage.
  try {
    localStorage.removeItem("token")
  } catch {
    // Storage can be unavailable (e.g. blocked by browser settings).
  }
  return refreshSession(dispatch)
})

// LOGOUT - revokes the refresh cookie on the server. Needs no access token,
// and clears the session here (and in other tabs) even if the request fails.

export const logoutThunk = createAsyncThunk<
  undefined,
  { broadcast?: boolean } | undefined
>("auth/logout", async (options = {}) => {
  try {
    await fetch(apiUrl("/auth/logout"), {
      method: "POST",
      credentials: "include",
    })
  } catch {
    // Offline or server down: still log out locally.
  }
  if (options.broadcast !== false) announceLogout()
  return undefined
})

// FETCH USER PROFILE - uses fetchWithAuth so token refresh auto-handled

export const fetchUserProfileThunk = createAsyncThunk<
  User,
  undefined,
  { dispatch: AppDispatch; state: RootState; rejectValue: string }
>("auth/fetchUserProfile", async (_, thunkAPI) => {
  try {
    const res = await fetchWithAuth("/profile", {}, thunkAPI)

    if (!res.ok) throw new Error("Failed to fetch profile")

    const data = (await res.json()) as User

    return data
  } catch (err) {
    return thunkAPI.rejectWithValue(
      err instanceof Error ? err.message : "Unable to fetch profile",
    )
  }
})

// UPDATE USER PROFILE - uses fetchWithAuth for automatic token refresh
export const updateUserProfileThunk = createAsyncThunk<
  User,
  { email: string; full_name: string },
  { dispatch: AppDispatch; state: RootState; rejectValue: string }
>("auth/updateUser", async (updates, thunkAPI) => {
  try {
    const res = await fetchWithAuth(
      "/profile",
      {
        method: "PATCH",
        body: JSON.stringify(updates),
      },
      thunkAPI,
    )

    if (!res.ok) throw new Error("Failed to update profile")

    const data = (await res.json()) as User

    return data
  } catch (err) {
    return thunkAPI.rejectWithValue(
      err instanceof Error ? err.message : "Update failed",
    )
  }
})

// UPDATE USER PROFILE PASSWORD - also uses fetchWithAuth for automatic token refresh

export const updateUserProfilePasswordThunk = createAsyncThunk<
  undefined,
  { current_password: string; new_password: string },
  { dispatch: AppDispatch; state: RootState; rejectValue: string }
>(
  "auth/updateUserPassword",
  async ({ current_password, new_password }, thunkAPI) => {
    try {
      const res = await fetchWithAuth(
        "/profile/change-password",
        {
          method: "POST",
          body: JSON.stringify({ current_password, new_password }),
        },
        thunkAPI,
      )

      if (!res.ok) {
        const errorData = await res.json().catch(() => null)
        const errorMsg =
          errorData?.detail ?? "Failed to change password due to server error"
        return thunkAPI.rejectWithValue(errorMsg)
      }

      return
    } catch (err) {
      return thunkAPI.rejectWithValue(
        err instanceof Error
          ? err.message
          : "Network error while changing password",
      )
    }
  },
)

// CHECK EMAIL AVAILABILITY - for the profile page. Uses fetchWithAuth: the
// backend requires a login for this check unless self-registration is on.
export const checkEmailAvailabilityThunk = createAsyncThunk<
  { available: boolean },
  string,
  { dispatch: AppDispatch; state: RootState; rejectValue: string }
>("auth/checkEmailAvailability", async (email, thunkAPI) => {
  try {
    const res = await fetchWithAuth(
      `/users/available?email=${encodeURIComponent(email)}`,
      {},
      thunkAPI,
    )
    if (!res.ok) throw new Error("SERVER_ERROR")
    return (await res.json()) as { available: boolean }
  } catch (err) {
    return thunkAPI.rejectWithValue(
      err instanceof Error ? err.message : "SERVER_ERROR",
    )
  }
})
