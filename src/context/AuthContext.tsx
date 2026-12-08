'use client'
/* eslint-disable @typescript-eslint/no-explicit-any */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Customer, getMe, getToken, login as apiLogin, register as apiRegister, setStoredCartId, setToken } from '@/lib/medusa'
import { ensureGuestSession, readGuestSession, type GuestSession } from '@/lib/guest'

type AuthState = {
  customer: Customer | null
  /** The customer's Medusa token, or the guest's rooms-API token in the guest version. */
  token: string | null
  loading: boolean
  /** The guest version (the app's Continue as Guest): sample rooms on the real backend, no saving. */
  isGuest: boolean
  guestUserId: string | null
  continueAsGuest: () => Promise<void>
  leaveGuest: () => void
  signIn: (email: string, password: string) => Promise<void>
  signUp: (input: { email: string; password: string; first_name?: string; last_name?: string }) => Promise<void>
  signOut: () => void
  refresh: () => Promise<Customer | null>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [token, setTok] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [guest, setGuest] = useState<GuestSession | null>(null)

  const refresh = useCallback(async () => {
    const t = getToken()
    setTok(t)
    if (!t) {
      setCustomer(null)
      return null
    }
    try {
      const me = await getMe(t)
      setCustomer(me)
      return me
    } catch (e: any) {
      if (e?.status === 401) {
        setToken(null)
        setTok(null)
      }
      setCustomer(null)
      return null
    }
  }, [])

  useEffect(() => {
    refresh()
      .then((me) => {
        // A guest sitting continues across reloads until they sign in.
        if (!me && typeof window !== 'undefined' && window.sessionStorage.getItem('ph_guest_on')) setGuest(readGuestSession())
      })
      .finally(() => setLoading(false))
  }, [refresh])

  const continueAsGuest = useCallback(async () => {
    const s = await ensureGuestSession()
    window.sessionStorage.setItem('ph_guest_on', '1')
    setGuest(s)
  }, [])

  // Leaving the guest version: the backend drops the guest's designs (best
  // effort); the stored session stays so the next guest sitting reuses it.
  const leaveGuest = useCallback(() => {
    const g = guest
    setGuest(null)
    try {
      window.sessionStorage.removeItem('ph_guest_on')
    } catch {
      // ignore
    }
    if (g) fetch('/api/guest/reset', { method: 'POST', headers: { Authorization: `Bearer ${g.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: g.user_id }) }).catch(() => {})
  }, [guest])

  const signIn = useCallback(async (email: string, password: string) => {
    const t = await apiLogin(email, password)
    setToken(t)
    leaveGuest()
    await refresh()
  }, [refresh, leaveGuest])

  const signUp = useCallback(async (input: { email: string; password: string; first_name?: string; last_name?: string }) => {
    const t = await apiRegister(input)
    setToken(t)
    leaveGuest()
    await refresh()
  }, [refresh, leaveGuest])

  const signOut = useCallback(() => {
    setToken(null)
    setStoredCartId(null) // the cart belongs to the account, not this browser
    setTok(null)
    setCustomer(null)
  }, [])

  const isGuest = !customer && !!guest
  const value = useMemo(
    () => ({ customer, token: token ?? (guest?.token || null), loading, isGuest, guestUserId: isGuest ? guest!.user_id : null, continueAsGuest, leaveGuest, signIn, signUp, signOut, refresh }),
    [customer, token, guest, loading, isGuest, continueAsGuest, leaveGuest, signIn, signUp, signOut, refresh],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
