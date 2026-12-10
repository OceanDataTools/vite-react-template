// Tell other tabs of this app when the user logs out, so they drop their
// in-memory access token at once instead of when it next expires. The
// refresh cookie is shared by all tabs, so after a logout their next refresh
// would fail anyway; this only makes it immediate.

const CHANNEL = "auth"
const LOGOUT = "logout"

function openChannel(): BroadcastChannel | null {
  return typeof BroadcastChannel === "undefined"
    ? null
    : new BroadcastChannel(CHANNEL)
}

export function announceLogout(): void {
  const channel = openChannel()
  channel?.postMessage(LOGOUT)
  channel?.close()
}

/** Calls onLogout when another tab logs out. Returns an unsubscribe function. */
export function onLogoutElsewhere(onLogout: () => void): () => void {
  const channel = openChannel()
  if (!channel) return () => undefined
  channel.onmessage = (event: MessageEvent) => {
    if (event.data === LOGOUT) onLogout()
  }
  return () => {
    channel.close()
  }
}
