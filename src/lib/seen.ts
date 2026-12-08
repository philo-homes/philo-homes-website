'use client'
// "New" badges (the app's notifications/seen.ts): what is new comes from the
// backend (result_unseen on rooms and designs); opening one tells the backend
// (POST /api/notifications/seen) and a local set hides the badge at once,
// before the next reload. Once per id per page load.

import { designHeaders } from './guest'

const seen = new Set<string>()
const listeners = new Set<() => void>()
const key = (kind: 'room' | 'design', id: string) => `${kind}:${id}`

export const seenLocally = (kind: 'room' | 'design', id: string) => seen.has(key(kind, id))

export function markSeen(kind: 'room' | 'design', id: string, token: string | null, guestUserId: string | null) {
  if (!id || !token || seen.has(key(kind, id))) return
  seen.add(key(kind, id))
  listeners.forEach((l) => l())
  fetch('/api/notifications/seen', { method: 'POST', cache: 'no-store', headers: { ...designHeaders(token, guestUserId), 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, id }) }).catch(() => {})
}

export function onSeenChange(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
