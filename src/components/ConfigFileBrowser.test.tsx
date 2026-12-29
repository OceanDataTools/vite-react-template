import { act, fireEvent, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { renderWithProviders } from "../utils/test-utils"
import { ConfigFileBrowser } from "./ConfigFileBrowser"

type Entry = { name: string; type: "file" | "dir"; rel_path: string }

const listing = (entries: Entry[]) =>
  new Response(
    JSON.stringify({
      path: "",
      entries: entries.map(e => ({ ...e, abs_path: null })),
    }),
    { status: 200 },
  )

const ROOT: Entry[] = [
  { name: "sub", type: "dir", rel_path: "sub" },
  { name: "root.yaml", type: "file", rel_path: "root.yaml" },
]
const SUB: Entry[] = [
  { name: "sub.yaml", type: "file", rel_path: "sub/sub.yaml" },
]

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("ConfigFileBrowser", () => {
  it("ignores a late response for a folder it has already left", async () => {
    // Root answers at once; "sub" answers only when we say so.
    let answerSub: (r: Response) => void = () => undefined
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        new URL(url).searchParams.get("path") === "sub"
          ? new Promise<Response>(resolve => {
              answerSub = resolve
            })
          : Promise.resolve(listing(ROOT)),
      ),
    )

    renderWithProviders(
      <ConfigFileBrowser selected={null} onSelect={vi.fn()} />,
    )
    fireEvent.click(await screen.findByText("sub"))
    // Back to the root before "sub" has answered.
    fireEvent.click(screen.getByRole("button", { name: "openrvdas" }))
    expect(await screen.findByText("root.yaml")).toBeInTheDocument()

    await act(async () => {
      answerSub(listing(SUB))
      await Promise.resolve()
    })

    expect(screen.getByText("root.yaml")).toBeInTheDocument()
    expect(screen.queryByText("sub.yaml")).not.toBeInTheDocument()
  })
})

describe("ConfigFileBrowser breadcrumb", () => {
  const listingFor = (url: string) =>
    Promise.resolve(
      listing(new URL(url).searchParams.get("path") === "sub" ? SUB : ROOT),
    )

  it("starts at a named root, shown as the current folder", async () => {
    vi.stubGlobal("fetch", vi.fn(listingFor))
    renderWithProviders(
      <ConfigFileBrowser selected={null} onSelect={vi.fn()} />,
    )
    await screen.findByText("root.yaml")

    const crumbs = screen.getByRole("navigation", { name: "Folder" })
    expect(crumbs).toHaveTextContent(/^openrvdas$/)
    expect(screen.getByText("openrvdas")).toHaveAttribute(
      "aria-current",
      "page",
    )
    expect(
      screen.queryByRole("button", { name: "openrvdas" }),
    ).not.toBeInTheDocument()
  })

  it("links every level but the current one, with / only between them", async () => {
    vi.stubGlobal("fetch", vi.fn(listingFor))
    renderWithProviders(
      <ConfigFileBrowser selected={null} onSelect={vi.fn()} />,
    )
    fireEvent.click(await screen.findByText("sub"))
    await screen.findByText("sub.yaml")

    const crumbs = screen.getByRole("navigation", { name: "Folder" })
    expect(crumbs).toHaveTextContent(/^openrvdas\s*\/\s*sub$/)
    expect(
      screen.getByText("sub", { selector: "[aria-current]" }),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "openrvdas" }))
    expect(await screen.findByText("root.yaml")).toBeInTheDocument()
  })
})
