import { useEffect, useState } from "react"
import { useAuthFetch } from "../hooks/useAuthFetch"

type FileEntry = {
  name: string
  type: "file" | "dir"
  rel_path: string
  abs_path: string | null
}

type Props = {
  selected: string | null
  onSelect: (relPath: string) => void
}

export function ConfigFileBrowser({ selected, onSelect }: Props) {
  const { authFetch } = useAuthFetch()
  const [path, setPath] = useState("")
  const [entries, setEntries] = useState<FileEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Reset loading/error here rather than in the effect (react-hooks/set-state-in-effect).
  // Same-path clicks are ignored: the effect wouldn't re-run to clear `loading`.
  const navigate = (next: string) => {
    if (next === path) return
    setLoading(true)
    setError(null)
    setPath(next)
  }

  useEffect(() => {
    // Ignore this response once the path has changed or the component has
    // unmounted: a slow answer for the previous folder must not replace the
    // current listing, and state can't be set after unmount.
    let stale = false
    authFetch(`/configuration/files?path=${encodeURIComponent(path)}`)
      .then(res =>
        res.ok
          ? res.json()
          : res.json().then((d: { detail?: string }) => {
              throw new Error(d.detail ?? "Failed to load files")
            }),
      )
      .then((data: { path: string; entries: FileEntry[] }) => {
        if (!stale) setEntries(data.entries)
      })
      .catch((e: unknown) => {
        if (!stale) setError(e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (!stale) setLoading(false)
      })
    return () => {
      stale = true
    }
  }, [path, authFetch])

  const segments = path ? path.split("/") : []

  return (
    <div className="space-y-2">
      {/* Breadcrumb: a named root, then each folder, with "/" only as a
          separator. Every level but the current one is a link. */}
      <nav aria-label="Folder">
        <ol className="flex items-center gap-1 text-xs font-mono flex-wrap opacity-70">
          {["openrvdas", ...segments].map((name, i, crumbs) => {
            const current = i === crumbs.length - 1
            return (
              <li key={i} className="flex items-center gap-1">
                {i > 0 && <span aria-hidden="true">/</span>}
                {current ? (
                  <span aria-current="page" className="opacity-100">
                    {name}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="cursor-pointer hover:opacity-100 hover:font-bold"
                    onClick={() => {
                      navigate(segments.slice(0, i).join("/"))
                    }}
                  >
                    {name}
                  </button>
                )}
              </li>
            )
          })}
        </ol>
      </nav>

      <div className="border border-base-300 rounded-box overflow-y-auto max-h-52">
        {loading ? (
          <div className="flex justify-center p-4">
            <span className="loading loading-spinner loading-sm" />
          </div>
        ) : error ? (
          <p className="text-error p-3 text-sm">{error}</p>
        ) : entries.length === 0 ? (
          <p className="opacity-50 p-3 text-sm">Empty directory</p>
        ) : (
          <ul className="divide-y divide-base-300">
            {entries.map(entry => (
              <li key={entry.rel_path}>
                {entry.type === "dir" ? (
                  <button
                    className="w-full text-left px-3 py-2 hover:bg-base-200 flex items-center gap-2 text-sm font-mono"
                    onClick={() => {
                      navigate(entry.rel_path)
                    }}
                  >
                    <span className="opacity-40 text-xs">▶</span>
                    {entry.name}
                    <span className="opacity-40">/</span>
                  </button>
                ) : (
                  <button
                    className={`w-full text-left px-3 py-2 flex items-center gap-2 text-sm font-mono transition-colors ${
                      selected === entry.rel_path
                        ? "bg-primary/15 text-primary"
                        : "hover:bg-base-200"
                    }`}
                    onClick={() => {
                      onSelect(entry.rel_path)
                    }}
                  >
                    <span className="opacity-40 text-xs">—</span>
                    {entry.name}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {selected && (
        <p className="text-xs font-mono opacity-50 truncate" title={selected}>
          {selected}
        </p>
      )}
    </div>
  )
}
