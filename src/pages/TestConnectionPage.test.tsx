import { act, fireEvent, screen, within } from "@testing-library/react"
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import type { RootState } from "../app/store"
import { renderWithProviders } from "../utils/test-utils"
import { TestConnectionPage } from "./TestConnectionPage"

class FakeWebSocket {
  static instances: FakeWebSocket[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  onclose: (() => void) | null = null
  sent: string[] = []
  url: string

  constructor(url: string) {
    this.url = url
    FakeWebSocket.instances.push(this)
  }

  send(msg: string) {
    this.sent.push(msg)
  }

  close() {
    this.onclose?.()
  }

  /** A message from the backend. */
  receive(msg: object) {
    this.onmessage?.({ data: JSON.stringify(msg) })
  }
}

const READERS = [
  {
    class: "MQTTReader",
    module: "logger.readers.mqtt_reader",
    summary: "Read messages from an MQTT broker.",
    parameters: [
      { name: "broker", required: true, default: null },
      { name: "topic", required: true, default: null },
      { name: "qos", required: false, default: 0 },
    ],
  },
  {
    class: "UDPReader",
    module: "logger.readers.udp_reader",
    summary: "Read UDP packets from network.",
    parameters: [{ name: "port", required: false, default: null }],
  },
]

const loggedIn: Partial<RootState> = {
  auth: {
    token: "test-token",
    user: {
      username: "test",
      full_name: "Test User",
      email: "test@example.com",
      roles: ["admin"],
    },
    loading: false,
    error: null,
    status: "ready",
  },
}

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))

/** Stub fetch by path; anything not listed stays pending. */
function stubFetch(routes: Partial<Record<string, () => Promise<Response>>>) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      const path = new URL(url).pathname.replace(/^\/api\/v1/, "")
      const route = routes[path]
      return route ? route() : new Promise<never>(() => undefined)
    }),
  )
}

function yamlEditor(): HTMLTextAreaElement {
  const area = document.querySelector("textarea")
  if (!area) throw new Error("no editor")
  return area
}

beforeAll(() => {
  // jsdom doesn't implement showModal()
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false
  }
})

beforeEach(() => {
  localStorage.clear()
  FakeWebSocket.instances = []
  vi.stubGlobal("WebSocket", FakeWebSocket)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("TestConnectionPage", () => {
  it("offers the backend's readers, and fills in a starting config", async () => {
    stubFetch({ "/test-connection/readers": () => json({ readers: READERS }) })
    renderWithProviders(<TestConnectionPage />, { preloadedState: loggedIn })

    const picker = await screen.findByRole<HTMLSelectElement>("combobox", {
      name: "Other",
    })
    expect(Array.from(picker.options).map(o => o.textContent)).toEqual([
      "Choose a reader…",
      "MQTTReader",
      "UDPReader",
    ])
    fireEvent.change(picker, { target: { value: "MQTTReader" } })

    expect(yamlEditor().value).toBe(
      [
        "class: MQTTReader",
        "kwargs:",
        "  broker:  # required",
        "  topic:  # required",
        "  # qos: 0",
      ].join("\n"),
    )

    // A quick pick still works, and clears the dropdown
    fireEvent.click(screen.getByRole("button", { name: "Serial Port" }))
    expect(picker.value).toBe("")
    expect(yamlEditor().value).toContain("class: SerialReader")
  })

  it("falls back to the quick picks without the readers endpoint", async () => {
    let answered: () => void = () => undefined
    const done = new Promise<void>(resolve => {
      answered = resolve
    })
    stubFetch({
      "/test-connection/readers": () => {
        answered()
        return json({ detail: "Not Found" }, 404)
      },
    })
    renderWithProviders(<TestConnectionPage />, { preloadedState: loggedIn })
    await act(async () => {
      await done
    })

    expect(
      screen.queryByRole("combobox", { name: "Other" }),
    ).not.toBeInTheDocument()
    for (const name of ["Serial Port", "UDP Port", "CDS Key"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument()
    }
  })

  it("ends the run at eof, and shows warnings and drops as it goes", async () => {
    stubFetch({
      "/test-connection/readers": () => json({ readers: READERS }),
      "/modes/": () => json([]),
    })
    renderWithProviders(<TestConnectionPage />, { preloadedState: loggedIn })

    fireEvent.click(screen.getByRole("button", { name: "Start" }))
    await screen.findByRole("button", { name: "Stop" })
    await vi.waitFor(() => {
      expect(FakeWebSocket.instances).toHaveLength(1)
    })
    const ws = FakeWebSocket.instances[0]

    act(() => {
      ws.onopen?.()
      ws.receive({ type: "status", message: "started" })
      ws.receive({
        type: "status",
        message: "warning: UDP port 6224 is also read by logger met",
      })
      ws.receive({ type: "record", data: "$GPZDA,1" })
      ws.receive({ type: "status", message: "dropped 3 records" })
    })
    // Still running: warnings and drops don't end the run
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument()
    expect(
      screen.getByText("warning: UDP port 6224 is also read by logger met"),
    ).toHaveClass("text-warning")
    expect(screen.getByText("dropped 3 records")).toHaveClass("text-warning")

    act(() => {
      ws.receive({ type: "status", message: "eof" })
    })
    expect(screen.getByText("End of data (eof)")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument()

    act(() => {
      ws.receive({ type: "status", message: "stopped" })
      ws.close()
    })
    expect(screen.queryByText("Connection closed")).not.toBeInTheDocument()
    expect(JSON.parse(ws.sent[0])).toMatchObject({ action: "start" })
  })

  it("imports a reader without what Test Connection refuses", async () => {
    stubFetch({
      "/test-connection/readers": () => json({ readers: READERS }),
      "/loggers/": () => json([{ id: "gyr1", configs: ["gyr1-net"] }]),
      "/configs/gyr1-net": () =>
        json({
          config_json: JSON.stringify({
            // One reader, not a list
            readers: {
              class: "ComposedReader",
              kwargs: {
                readers: [{ class: "UDPReader", kwargs: { port: 6224 } }],
                transforms: [
                  { class: "PrefixTransform", kwargs: { prefix: "g" } },
                ],
              },
            },
            writers: [{ class: "UDPWriter", kwargs: { port: 6225 } }],
          }),
        }),
    })
    renderWithProviders(<TestConnectionPage />, { preloadedState: loggedIn })

    fireEvent.click(screen.getByRole("button", { name: "Import from config…" }))
    const dialog = screen.getByRole("dialog", { hidden: true })
    fireEvent.click(
      await within(dialog).findByRole("button", {
        name: "gyr1-net",
        hidden: true,
      }),
    )

    await vi.waitFor(() => {
      expect(yamlEditor().value).toContain("class: ComposedReader")
    })
    const yaml = yamlEditor().value
    expect(yaml.split("\n")[0]).toBe(
      "# Removed transforms: Test Connection only builds readers.",
    )
    expect(yaml).toContain("class: UDPReader")
    expect(yaml).not.toContain("PrefixTransform")
    expect(yaml).not.toContain("UDPWriter")
  })
})
