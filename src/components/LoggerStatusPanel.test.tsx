import { screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it } from "vitest"
import { makeStore } from "../app/store"
import { renderWithProviders } from "../utils/test-utils"
import { LoggerStatusPanel } from "./LoggerStatusPanel"

const renderPanel = () => {
  const initial = makeStore().getState()
  renderWithProviders(
    <MemoryRouter>
      <LoggerStatusPanel />
    </MemoryRouter>,
    {
      preloadedState: {
        openrvdas: {
          ...initial.openrvdas,
          loggers: [
            {
              id: "gyr1",
              configs: ["gyr1-net"],
              active_config: "gyr1-net",
              running: true,
            },
          ],
        },
      },
    },
  )
  return screen.getByRole("slider")
}

afterEach(() => {
  localStorage.clear()
})

describe("LoggerStatusPanel tile size", () => {
  it("ranges from 10rem to 22rem", () => {
    const slider = renderPanel()
    expect(slider).toHaveAttribute("min", "10")
    expect(slider).toHaveAttribute("max", "22")
  })

  it("brings a size saved below the minimum into range", () => {
    localStorage.setItem("loggerStatusPanel.tileRem", "7")
    expect(renderPanel()).toHaveValue("10")
  })
})
