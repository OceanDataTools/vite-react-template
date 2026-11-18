import { screen } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import {
  App,
  ProtectedRoute,
  RequireAuth,
  RequireFeature,
  RequireUnAuth,
} from "./App"
import type { AuthFeaturesState } from "./features/authFeatures/authFeaturesSlice"
import { AppConfig } from "./config"
import { renderWithProviders } from "./utils/test-utils"
import type { RootState } from "./app/store"

const authState = (
  overrides: {
    token?: string | null
    roles?: string[]
    status?: "restoring" | "ready"
  } = {},
): Partial<RootState> => ({
  auth: {
    token: overrides.token ?? null,
    user: overrides.token
      ? {
          username: "test",
          full_name: "Test User",
          email: "test@example.com",
          roles: overrides.roles ?? [],
        }
      : null,
    loading: false,
    error: null,
    status: overrides.status ?? "ready",
  },
})

describe("RequireAuth", () => {
  test("redirects to /login when there is no token", () => {
    renderWithProviders(
      <MemoryRouter initialEntries={["/protected"]}>
        <Routes>
          <Route element={<RequireAuth />}>
            <Route path="/protected" element={<div>Protected content</div>} />
          </Route>
          <Route path="/login" element={<div>Login page</div>} />
        </Routes>
      </MemoryRouter>,
      { preloadedState: authState() },
    )

    expect(screen.getByText("Login page")).toBeInTheDocument()
    expect(screen.queryByText("Protected content")).not.toBeInTheDocument()
  })

  test("renders the outlet when a token is present", () => {
    renderWithProviders(
      <MemoryRouter initialEntries={["/protected"]}>
        <Routes>
          <Route element={<RequireAuth />}>
            <Route path="/protected" element={<div>Protected content</div>} />
          </Route>
          <Route path="/login" element={<div>Login page</div>} />
        </Routes>
      </MemoryRouter>,
      { preloadedState: authState({ token: "test-token" }) },
    )

    expect(screen.getByText("Protected content")).toBeInTheDocument()
  })
})

describe("guards while the session is being restored", () => {
  const renderAt = (path: string) =>
    renderWithProviders(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<RequireAuth />}>
            <Route path="/protected" element={<div>Protected content</div>} />
          </Route>
          <Route element={<RequireUnAuth />}>
            <Route path="/login" element={<div>Login page</div>} />
          </Route>
          <Route path="/" element={<div>Home page</div>} />
        </Routes>
      </MemoryRouter>,
      { preloadedState: authState({ status: "restoring" }) },
    )

  test("RequireAuth renders nothing and doesn't redirect to /login", () => {
    renderAt("/protected")
    expect(screen.queryByText("Login page")).not.toBeInTheDocument()
    expect(screen.queryByText("Protected content")).not.toBeInTheDocument()
  })

  test("RequireUnAuth renders nothing and doesn't redirect to /", () => {
    renderAt("/login")
    expect(screen.queryByText("Login page")).not.toBeInTheDocument()
    expect(screen.queryByText("Home page")).not.toBeInTheDocument()
  })
})

describe("RequireUnAuth", () => {
  test("redirects to / when a token is present", () => {
    renderWithProviders(
      <MemoryRouter initialEntries={["/login"]}>
        <Routes>
          <Route element={<RequireUnAuth />}>
            <Route path="/login" element={<div>Login page</div>} />
          </Route>
          <Route path="/" element={<div>Home page</div>} />
        </Routes>
      </MemoryRouter>,
      { preloadedState: authState({ token: "test-token" }) },
    )

    expect(screen.getByText("Home page")).toBeInTheDocument()
    expect(screen.queryByText("Login page")).not.toBeInTheDocument()
  })

  test("renders the outlet when there is no token", () => {
    renderWithProviders(
      <MemoryRouter initialEntries={["/login"]}>
        <Routes>
          <Route element={<RequireUnAuth />}>
            <Route path="/login" element={<div>Login page</div>} />
          </Route>
          <Route path="/" element={<div>Home page</div>} />
        </Routes>
      </MemoryRouter>,
      { preloadedState: authState() },
    )

    expect(screen.getByText("Login page")).toBeInTheDocument()
  })
})

describe("ProtectedRoute", () => {
  test("renders the element when the user has a required role", () => {
    renderWithProviders(
      <MemoryRouter initialEntries={["/admin"]}>
        <Routes>
          <Route
            path="/admin"
            element={
              <ProtectedRoute
                rolesAllowed={["admin"]}
                element={<div>Admin content</div>}
              />
            }
          />
          <Route path="/" element={<div>Home page</div>} />
        </Routes>
      </MemoryRouter>,
      { preloadedState: authState({ token: "test-token", roles: ["admin"] }) },
    )

    expect(screen.getByText("Admin content")).toBeInTheDocument()
  })

  test("redirects to / when the user lacks the required role", () => {
    renderWithProviders(
      <MemoryRouter initialEntries={["/admin"]}>
        <Routes>
          <Route
            path="/admin"
            element={
              <ProtectedRoute
                rolesAllowed={["admin"]}
                element={<div>Admin content</div>}
              />
            }
          />
          <Route path="/" element={<div>Home page</div>} />
        </Routes>
      </MemoryRouter>,
      { preloadedState: authState({ token: "test-token", roles: ["viewer"] }) },
    )

    expect(screen.getByText("Home page")).toBeInTheDocument()
    expect(screen.queryByText("Admin content")).not.toBeInTheDocument()
  })

  test("renders the element when no roles are required", () => {
    renderWithProviders(
      <MemoryRouter initialEntries={["/apikeys"]}>
        <Routes>
          <Route
            path="/apikeys"
            element={<ProtectedRoute element={<div>API keys</div>} />}
          />
        </Routes>
      </MemoryRouter>,
      { preloadedState: authState({ token: "test-token" }) },
    )

    expect(screen.getByText("API keys")).toBeInTheDocument()
  })
})

describe("RequireFeature", () => {
  const renderAt = (path: string, authFeatures: AuthFeaturesState) =>
    renderWithProviders(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<RequireFeature feature="self_register" />}>
            <Route path="/register" element={<div>Register page</div>} />
          </Route>
          <Route element={<RequireFeature feature="password_reset" />}>
            <Route path="/reset-password" element={<div>Reset page</div>} />
          </Route>
          <Route path="/login" element={<div>Login page</div>} />
        </Routes>
      </MemoryRouter>,
      { preloadedState: { authFeatures } },
    )

  test("renders nothing, and doesn't redirect, while features are loading", () => {
    renderAt("/reset-password?token=abc", {
      self_register: false,
      password_reset: false,
      status: "loading",
    })
    expect(screen.queryByText("Reset page")).not.toBeInTheDocument()
    expect(screen.queryByText("Login page")).not.toBeInTheDocument()
  })

  test("renders the page when its feature is on", () => {
    renderAt("/reset-password?token=abc", {
      self_register: false,
      password_reset: true,
      status: "loaded",
    })
    expect(screen.getByText("Reset page")).toBeInTheDocument()
  })

  test("redirects to /login when its feature is off", () => {
    renderAt("/register", {
      self_register: false,
      password_reset: true,
      status: "loaded",
    })
    expect(screen.getByText("Login page")).toBeInTheDocument()
    expect(screen.queryByText("Register page")).not.toBeInTheDocument()
  })

  test("redirects to /login when the features request failed", () => {
    renderAt("/reset-password", {
      self_register: false,
      password_reset: false,
      status: "failed",
    })
    expect(screen.getByText("Login page")).toBeInTheDocument()
  })
})

describe("App", () => {
  test("renders without crashing and sets the document title", () => {
    window.history.pushState({}, "", "/")

    renderWithProviders(<App />)

    // The version is fetched from the backend at runtime (useAppVersion), so
    // before it resolves the title is just the project name.
    expect(document.title).toBe(AppConfig.project)
  })
})
