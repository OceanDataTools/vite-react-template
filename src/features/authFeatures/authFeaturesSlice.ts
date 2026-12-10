import { createAsyncThunk, createSlice } from "@reduxjs/toolkit"
import { apiUrl } from "../../utils/api"

// Optional auth features the backend has turned on, from the public
// GET /api/v1/auth/features. The backend doesn't register routes for features
// that are off; this only decides which links and pages the UI shows.
export type AuthFeatures = {
  self_register: boolean
  password_reset: boolean
}

export type AuthFeaturesState = AuthFeatures & {
  // "idle"/"loading": not known yet. "failed": treat everything as off.
  status: "idle" | "loading" | "loaded" | "failed"
}

export type AuthFeature = keyof AuthFeatures

// Everything is off until the backend says otherwise.
export const initialAuthFeaturesState: AuthFeaturesState = {
  self_register: false,
  password_reset: false,
  status: "idle",
}

export const fetchAuthFeaturesThunk = createAsyncThunk<
  AuthFeatures,
  undefined,
  { rejectValue: string }
>("authFeatures/fetch", async (_, { rejectWithValue }) => {
  try {
    const res = await fetch(apiUrl("/auth/features"))
    if (!res.ok) return rejectWithValue(`HTTP ${String(res.status)}`)
    const body = (await res.json()) as Partial<AuthFeatures>
    // Only an explicit true turns a feature on.
    return {
      self_register: body.self_register === true,
      password_reset: body.password_reset === true,
    }
  } catch (err) {
    return rejectWithValue(err instanceof Error ? err.message : "Unknown error")
  }
})

export const authFeaturesSlice = createSlice({
  name: "authFeatures",
  initialState: initialAuthFeaturesState,
  reducers: {},
  extraReducers: builder => {
    builder
      .addCase(fetchAuthFeaturesThunk.pending, state => {
        state.status = "loading"
      })
      .addCase(fetchAuthFeaturesThunk.fulfilled, (_state, action) => ({
        ...action.payload,
        status: "loaded",
      }))
      .addCase(fetchAuthFeaturesThunk.rejected, () => ({
        ...initialAuthFeaturesState,
        status: "failed",
      }))
  },
})
