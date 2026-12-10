import { useEffect } from "react"
import type { JSX } from "react"
import { useAppDispatch, useAppSelector } from "./app/hooks"
import { AppConfig } from "./config"
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Routes,
  Route,
  useLocation,
} from "react-router-dom"
import type { RootState } from "./app/store"
import { logout } from "./features/auth/authSlice"
import {
  fetchUserProfileThunk,
  restoreSessionThunk,
} from "./features/auth/authThunks"
import { onLogoutElsewhere } from "./features/auth/sessionSync"
import type { AuthFeature } from "./features/authFeatures/authFeaturesSlice"
import { fetchAuthFeaturesThunk } from "./features/authFeatures/authFeaturesSlice"
import { useAppVersion } from "./hooks/useAppVersion"
import { useLoggerStateWS } from "./hooks/useLoggerStateWS"
import MainLayout from "./components/MainLayout"
import { ForgotPasswordForm } from "./pages/ForgotPasswordForm"
import { Home } from "./pages/Home"
import { LoginForm } from "./pages/LoginForm"
import { LoggerStatusPage } from "./pages/LoggerStatusPage"
import { LogsPage } from "./pages/LogsPage"
import { RegisterForm } from "./pages/RegisterForm"
import { ResetPasswordForm } from "./pages/ResetPasswordForm"
import { TemplateBuilderPage } from "./pages/TemplateBuilderPage"
import { TestConnectionPage } from "./pages/TestConnectionPage"
import { VerifyParserPage } from "./pages/VerifyParserPage"
import { navRoutes } from "./routes"

// Both guards render nothing until the startup session restore has answered,
// so a reload doesn't bounce a logged-in user to /login (or a logged-out one
// away from it) before the refresh cookie has been checked.
export const RequireAuth = () => {
  const { token, status } = useAppSelector((state: RootState) => state.auth)
  const location = useLocation()

  if (status === "restoring") return null
  if (!token) return <Navigate to="/login" state={{ from: location }} replace />

  return <Outlet />
}

export const RequireUnAuth = () => {
  const { token, status } = useAppSelector((state: RootState) => state.auth)
  const location = useLocation()

  if (status === "restoring") return null
  if (token) return <Navigate to="/" state={{ from: location }} replace />

  return <Outlet />
}

// Shows the page only if the backend has the feature turned on (see
// GET /api/v1/auth/features). Waits while that's still loading, so a link
// opened directly (e.g. a reset link from an email) isn't redirected away
// before the answer arrives. Off, or the request failed: go to /login.
export const RequireFeature = ({ feature }: { feature: AuthFeature }) => {
  const features = useAppSelector((state: RootState) => state.authFeatures)

  if (features.status === "idle" || features.status === "loading") return null
  if (!features[feature]) return <Navigate to="/login" replace />

  return <Outlet />
}

type ProtectedRouteProps = {
  rolesAllowed?: string[]
  element: JSX.Element
}

export const ProtectedRoute = ({
  rolesAllowed,
  element,
}: ProtectedRouteProps): JSX.Element => {
  const user = useAppSelector((state: RootState) => state.auth.user)
  const location = useLocation()

  const roles = user?.roles ?? []
  if (!rolesAllowed || rolesAllowed.some(role => roles.includes(role))) {
    return element
  }

  return <Navigate to="/" state={{ from: location }} replace />
}

export const App = () => {
  const dispatch = useAppDispatch()
  const token = useAppSelector((state: RootState) => state.auth.token)
  const version = useAppVersion()
  useLoggerStateWS()

  useEffect(() => {
    document.title = version
      ? `${AppConfig.project} v${version}`
      : AppConfig.project
  }, [version])

  useEffect(() => {
    void dispatch(fetchAuthFeaturesThunk())
  }, [dispatch])

  // Log back in from the HttpOnly refresh cookie, if there is a valid one.
  useEffect(() => {
    void dispatch(restoreSessionThunk())
  }, [dispatch])

  useEffect(() => onLogoutElsewhere(() => dispatch(logout())), [dispatch])

  useEffect(() => {
    if (token) void dispatch(fetchUserProfileThunk())
  }, [token, dispatch])

  return (
    <BrowserRouter>
      <Routes>
        <Route element={<MainLayout />}>
          <Route element={<RequireUnAuth />}>
            <Route path="/login" element={<LoginForm />} />
            <Route element={<RequireFeature feature="self_register" />}>
              <Route path="/register" element={<RegisterForm />} />
            </Route>
            <Route element={<RequireFeature feature="password_reset" />}>
              <Route path="/reset-password" element={<ResetPasswordForm />} />
              <Route path="/forgot-password" element={<ForgotPasswordForm />} />
            </Route>
            {navRoutes
              .filter(r => r.isPublic === true)
              .map(({ path, element: Component }) =>
                Component ? (
                  <Route key={path} path={path} element={<Component />} />
                ) : null,
              )}
          </Route>

          <Route element={<RequireAuth />}>
            {navRoutes
              .filter(r => !r.isPublic)
              .map(({ path, element: Component, required_roles }) =>
                Component ? (
                  <Route
                    key={path}
                    path={path}
                    element={
                      <ProtectedRoute
                        rolesAllowed={required_roles}
                        element={<Component />}
                      />
                    }
                  />
                ) : null,
              )}
          </Route>

          <Route element={<RequireAuth />}>
            <Route
              path="/tools/template-builder"
              element={<TemplateBuilderPage />}
            />
            <Route
              path="/tools/test-connection"
              element={<TestConnectionPage />}
            />
            <Route path="/tools/verify-parser" element={<VerifyParserPage />} />
          </Route>

          <Route path="/" element={<Home />} />
          <Route path="/logs" element={<LogsPage />} />
          <Route path="/status" element={<LoggerStatusPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
