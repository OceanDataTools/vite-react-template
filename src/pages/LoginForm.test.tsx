import { screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it } from "vitest"
import type { AuthFeaturesState } from "../features/authFeatures/authFeaturesSlice"
import { renderWithProviders } from "../utils/test-utils"
import { LoginForm } from "./LoginForm"

const renderLogin = (authFeatures: AuthFeaturesState) =>
  renderWithProviders(
    <MemoryRouter>
      <LoginForm />
    </MemoryRouter>,
    { preloadedState: { authFeatures } },
  )

describe("LoginForm links", () => {
  it("shows neither link before the features are known", () => {
    renderLogin({ self_register: false, password_reset: false, status: "idle" })
    expect(screen.queryByText("Register")).not.toBeInTheDocument()
    expect(screen.queryByText("Forgot Password")).not.toBeInTheDocument()
  })

  it("shows neither link when the features request failed", () => {
    renderLogin({
      self_register: false,
      password_reset: false,
      status: "failed",
    })
    expect(screen.queryByText("Register")).not.toBeInTheDocument()
    expect(screen.queryByText("Forgot Password")).not.toBeInTheDocument()
  })

  it("shows only the links for features that are on", () => {
    renderLogin({
      self_register: false,
      password_reset: true,
      status: "loaded",
    })
    expect(screen.queryByText("Register")).not.toBeInTheDocument()
    expect(screen.getByText("Forgot Password")).toHaveAttribute(
      "href",
      "/forgot-password",
    )
  })

  it("shows both links when both features are on", () => {
    renderLogin({ self_register: true, password_reset: true, status: "loaded" })
    expect(screen.getByText("Register")).toHaveAttribute("href", "/register")
    expect(screen.getByText("Forgot Password")).toBeInTheDocument()
  })
})
