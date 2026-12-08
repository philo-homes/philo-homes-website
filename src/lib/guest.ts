'use client'
/* eslint-disable @typescript-eslint/no-explicit-any */
// The guest version, the app's way (philo-homes-mobile src/guest): "Continue
// as Guest" gets a token from the rooms API (not Medusa) and the backend's
// sample rooms to design in, on the real backend. Saving a design, Whole room
// and rendering need sign-in; what the guest was doing is kept here meanwhile
// and replayed on the account's sample room after sign-in.

export type GuestSession = { user_id: string; token: string; expires_at: string }

const SESSION_KEY = 'ph_guest_session'
const RESET_KEY = 'ph_guest_reset_done' // sessionStorage: reset sent once per sitting
const PENDING_DESIGN_KEY = 'ph_pending_guest_design'
const PENDING_WHOLE_KEY = 'ph_pending_guest_whole'
const RENEW_BEFORE_MS = 24 * 60 * 60 * 1000
const PENDING_TTL_MS = 60 * 60 * 1000

const storage = (kind: 'local' | 'session') => (typeof window === 'undefined' ? null : kind === 'local' ? window.localStorage : window.sessionStorage)

export function readGuestSession(): GuestSession | null {
  try {
    const raw = storage('local')?.getItem(SESSION_KEY)
    const s = raw ? (JSON.parse(raw) as GuestSession) : null
    return s?.token && s.user_id ? s : null
  } catch {
    return null
  }
}
export function writeGuestSession(s: GuestSession | null) {
  try {
    if (s) storage('local')?.setItem(SESSION_KEY, JSON.stringify(s))
    else storage('local')?.removeItem(SESSION_KEY)
  } catch {
    // storage blocked
  }
}

let pending: Promise<GuestSession> | null = null
/** A valid guest session: the stored one, renewed (same guest id) when it is within a day of expiring. */
export function ensureGuestSession(): Promise<GuestSession> {
  const have = readGuestSession()
  if (have && Date.parse(have.expires_at) - Date.now() > RENEW_BEFORE_MS) return Promise.resolve(have)
  if (!pending) {
    pending = fetch('/api/guest/session', { method: 'POST', cache: 'no-store', headers: have ? { Authorization: `Bearer ${have.token}` } : {} })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(body?.message || 'The guest version is not available right now.')
        const s = body as GuestSession
        writeGuestSession(s)
        return s
      })
      .finally(() => {
        pending = null
      })
  }
  return pending
}

/** True once per sitting: the first room load of a guest session drops the designs a previous sitting left. */
export function takeGuestReset(): boolean {
  const ss = storage('session')
  if (!ss || ss.getItem(RESET_KEY)) return false
  ss.setItem(RESET_KEY, '1')
  return true
}

/** Headers for /api/designs and friends: the bearer, plus who the guest is. */
export function designHeaders(token: string, guestUserId: string | null, reset = false): Record<string, string> {
  return { Authorization: `Bearer ${token}`, ...(guestUserId ? { 'x-guest-user': guestUserId, ...(reset ? { 'x-guest-reset': '1' } : {}) } : {}) }
}

// ---- what a guest was doing, kept for an hour across the sign-in redirect ----

export type PendingGuestDesign = { roomType: string; name: string; scene: { furnitureUrls: any[]; hiddenRoomNodes: number[] }; savedAt: number }
export type PendingGuestWholeRoom = { roomType: string; style: string; prompt: string; bedSize: string; keepExisting: boolean; savedAt: number }

const readPending = <T extends { savedAt: number }>(key: string): T | null => {
  try {
    const raw = storage('session')?.getItem(key)
    const p = raw ? (JSON.parse(raw) as T) : null
    if (!p || Date.now() - p.savedAt > PENDING_TTL_MS) return null
    return p
  } catch {
    return null
  }
}
const writePending = (key: string, value: unknown | null) => {
  try {
    if (value) storage('session')?.setItem(key, JSON.stringify(value))
    else storage('session')?.removeItem(key)
  } catch {
    // storage blocked
  }
}

export const keepPendingGuestDesign = (d: Omit<PendingGuestDesign, 'savedAt'>) => writePending(PENDING_DESIGN_KEY, { ...d, savedAt: Date.now() })
export const takePendingGuestDesign = (): PendingGuestDesign | null => {
  const p = readPending<PendingGuestDesign>(PENDING_DESIGN_KEY)
  writePending(PENDING_DESIGN_KEY, null)
  return p
}
export const keepPendingGuestWholeRoom = (d: Omit<PendingGuestWholeRoom, 'savedAt'>) => writePending(PENDING_WHOLE_KEY, { ...d, savedAt: Date.now() })
export const peekPendingGuestWholeRoom = (): PendingGuestWholeRoom | null => readPending<PendingGuestWholeRoom>(PENDING_WHOLE_KEY)
export const clearPendingGuestWholeRoom = () => writePending(PENDING_WHOLE_KEY, null)
