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
