'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, X } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { designHeaders } from '@/lib/guest'
import { seenLocally } from '@/lib/seen'

// The web's share of the app's task-done notifications (PR 35): the away
// notice ("Your design finished while you were away") and presence pings.
// Push, the pre-prompt and deep links stay on the phone.

const LAST_ACTIVE_KEY = 'ph_last_active_at'
const INSTALL_KEY = 'ph_install_id'
const PRESENCE_MS = 60000
const NOTICE_MS = 8000

type Unseen = {
  rooms: Array<{ room_id: string; room_type?: string; outcome: string; result_finished_at: string }>
  designs: Array<{ design_id: string; room_id: string; outcome: string; result_finished_at: string }>
}

const installId = () => {
  try {
    let id = window.localStorage.getItem(INSTALL_KEY)
    if (!id) {
      id = typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`
      window.localStorage.setItem(INSTALL_KEY, id)
    }
    return id
  } catch {
    return 'web'
  }
}

/** The notice's text (the app's awaySelection). */
function noticeText(rooms: number, designs: number) {
  if (rooms === 1 && designs === 0) return 'Your room finished while you were away'
  if (rooms === 0 && designs === 1) return 'Your design finished while you were away'
  const parts = [rooms ? `${rooms} room${rooms === 1 ? '' : 's'}` : '', designs ? `${designs} design${designs === 1 ? '' : 's'}` : ''].filter(Boolean)
  return `${parts.join(' and ')} finished while you were away`
}

export default function Notifications() {
  const { customer, token, guestUserId, loading } = useAuth()
  const router = useRouter()
  const userId = customer?.id ?? guestUserId
  const [notice, setNotice] = useState<{ text: string; href: string } | null>(null)

  useEffect(() => {
    if (loading || !userId || !token) return
    const headers = { ...designHeaders(token, guestUserId), 'Content-Type': 'application/json' }
    const ping = (state: 'active' | 'background') => fetch('/api/notifications/presence', { method: 'POST', keepalive: true, cache: 'no-store', headers, body: JSON.stringify({ state, install_id: installId() }) }).catch(() => {})

    // Away check: what finished since this browser was last here (not on the first visit).
    const check = async () => {
      let last: string | null = null
      try {
        last = window.localStorage.getItem(LAST_ACTIVE_KEY)
        window.localStorage.setItem(LAST_ACTIVE_KEY, new Date().toISOString())
      } catch {
        return
      }
      if (!last) return
      const r = await fetch('/api/notifications/unseen', { headers, cache: 'no-store' }).catch(() => null)
      if (!r?.ok) return
      const u = (await r.json()) as Unseen
      const rooms = (u.rooms ?? []).filter((x) => x.result_finished_at > last! && !seenLocally('room', x.room_id)).sort((a, b) => b.result_finished_at.localeCompare(a.result_finished_at))
      const designs = (u.designs ?? []).filter((x) => x.result_finished_at > last! && !seenLocally('design', x.design_id)).sort((a, b) => b.result_finished_at.localeCompare(a.result_finished_at))
      if (!rooms.length && !designs.length) return
      const newest = designs[0] && (!rooms[0] || designs[0].result_finished_at >= rooms[0].result_finished_at) ? { href: `/designs/${designs[0].design_id}` } : { href: `/designs?room=${rooms[0].room_id}${rooms[0].room_type ? `&type=${encodeURIComponent(rooms[0].room_type)}` : ''}` }
      setNotice({ text: noticeText(rooms.length, designs.length), href: newest.href })
    }

    let timer: ReturnType<typeof setInterval> | null = null
    const start = () => {
      ping('active')
      if (!timer) timer = setInterval(() => ping('active'), PRESENCE_MS)
    }
    const stop = () => {
      if (timer) clearInterval(timer)
      timer = null
      ping('background')
      try {
        window.localStorage.setItem(LAST_ACTIVE_KEY, new Date().toISOString())
      } catch {
        // ignore
      }
    }
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        check()
        start()
      } else stop()
    }
    check()
    if (document.visibilityState === 'visible') start()
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('pagehide', stop)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('pagehide', stop)
      if (timer) clearInterval(timer)
    }
  }, [loading, userId, token, guestUserId])

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), NOTICE_MS)
    return () => clearTimeout(t)
  }, [notice])

  if (!notice) return null
  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] flex items-center gap-3 bg-[#10182B] text-white text-sm px-4 py-2 shadow-lg rounded-full">
      <Check size={16} className="text-green-400" />
      <button onClick={() => { router.push(notice.href); setNotice(null) }} className="hover:underline">{notice.text}</button>
      <button onClick={() => setNotice(null)} aria-label="Dismiss"><X size={14} /></button>
    </div>
  )
}
