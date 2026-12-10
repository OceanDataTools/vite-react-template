import { createSlice } from "@reduxjs/toolkit"
import {
  loginThunk,
  refreshTokenThunk,
  restoreSessionThunk,
  logoutThunk,
  fetchUserProfileThunk,
  updateUserProfileThunk,
  updateUserProfilePasswordThunk,
} from "./authThunks"
import type { User } from "./authThunks"

export type AuthState = {
  token: string | null
  user: User | null
  loading: boolean
  error: string | null
  // "restoring" until the startup refresh (restoreSessionThunk) has answered;
  // route guards wait instead of redirecting meanwhile.
  status: "restoring" | "ready"
}

// The access token lives only in memory, never in localStorage or
// sessionStorage, so a script injected into the page can't read a stored
// copy. Sessions survive reloads through the HttpOnly refresh cookie: on
// startup, restoreSessionThunk exchanges it for a new access token.
export const initialState: AuthState = {
  token: null,
  user: null,
  loading: false,
  error: null,
  status: "restoring",
}

export const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    clearAuthError(state) {
      state.error = null
    },
    logout(state) {
      state.token = null
      state.user = null
      state.error = null
    },
  },
  extraReducers: builder => {
    builder
      .addCase(loginThunk.pending, state => {
        state.loading = true
        state.error = null
      })
      .addCase(loginThunk.fulfilled, (state, action) => {
        state.token = action.payload.token
        state.loading = false
      })
      .addCase(loginThunk.rejected, (state, action) => {
        state.loading = false
        state.error = action.payload ?? null
      })
      .addCase(refreshTokenThunk.fulfilled, (state, action) => {
        state.token = action.payload.token
      })
      .addCase(restoreSessionThunk.fulfilled, state => {
        state.status = "ready"
      })
      // Logout clears the session here even if the server couldn't be reached.
      .addCase(logoutThunk.fulfilled, state => {
        state.token = null
        state.user = null
        state.error = null
      })
      .addCase(fetchUserProfileThunk.fulfilled, (state, action) => {
        state.user = action.payload
        state.error = null
      })
      .addCase(fetchUserProfileThunk.rejected, (state, action) => {
        state.user = null
        state.error = action.payload ?? null
      })
      .addCase(updateUserProfileThunk.fulfilled, (state, action) => {
        state.user = action.payload
        state.error = null
      })
      .addCase(updateUserProfilePasswordThunk.fulfilled, state => {
        state.error = null
      })
  },
})

export const { clearAuthError, logout } = authSlice.actions
