'use client'

// A button's tooltip, the web twin of the app's long-press tips: a mouse
// hover (after ~400 ms) or a touch long press (~450 ms) shows a small dark
// bubble saying what the button does. A long press never also clicks.
// Wraps its child in an inline span; the bubble is fixed-positioned and kept
// inside the viewport.

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'

const HOVER_MS = 400
const LONG_PRESS_MS = 450
const HIDE_MS = 3000

export default function Tip({ text, children, className = '' }: { text: string; children: ReactNode; className?: string }) {
  const id = useId()
  const wrap = useRef<HTMLSpanElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressed = useRef(false)
  const [pos, setPos] = useState<{ left: number; top: number; below: boolean } | null>(null)

  const clear = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }
  const hide = useCallback(() => {
    clear()
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = null
    setPos(null)
  }, [])
  const show = useCallback(() => {
    const el = wrap.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const W = Math.min(260, window.innerWidth - 16)
    const left = Math.min(Math.max(8, r.left + r.width / 2 - W / 2), window.innerWidth - W - 8)
    // Above the button, unless there is no room there.
    const below = r.top < 72
    setPos({ left, top: below ? r.bottom + 8 : r.top - 8, below })
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setPos(null), HIDE_MS)
  }, [])
  useEffect(() => () => {
    clear()
    if (hideTimer.current) clearTimeout(hideTimer.current)
  }, [])

  return (
    <span
      ref={wrap}
      className={`inline-flex ${className}`}
      aria-describedby={pos ? id : undefined}
      onPointerEnter={(e) => {
        if (e.pointerType !== 'mouse') return
        clear()
        timer.current = setTimeout(show, HOVER_MS)
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') hide()
      }}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse') {
          hide()
          return
        }
        longPressed.current = false
        clear()
        timer.current = setTimeout(() => {
          longPressed.current = true
          show()
        }, LONG_PRESS_MS)
      }}
      onPointerUp={(e) => {
        if (e.pointerType !== 'mouse') clear()
      }}
      onPointerCancel={() => clear()}
      onContextMenu={(e) => {
        // iOS/Android open a context menu on a long press: the tip replaces it.
        if (longPressed.current) e.preventDefault()
      }}
      onClickCapture={(e) => {
        if (longPressed.current) {
          longPressed.current = false
          e.preventDefault()
          e.stopPropagation()
        }
      }}
    >
      {children}
      {pos && (
        <span
          id={id}
          role="tooltip"
          className="fixed z-[1000] max-w-[260px] rounded-md bg-[#171717]/95 px-3 py-2 text-xs leading-snug text-white shadow-lg pointer-events-none normal-case tracking-normal text-left font-normal"
          style={{ left: pos.left, top: pos.top, transform: pos.below ? undefined : 'translateY(-100%)' }}
        >
          {text}
        </span>
      )}
    </span>
  )
}

/** "Hover over a button…" with a mouse, "Long-press a button…" on touch. */
export function TipHint({ className = '' }: { className?: string }) {
  const [hover, setHover] = useState(true)
  useEffect(() => {
    const mq = window.matchMedia('(hover: hover)')
    setHover(mq.matches)
    const on = () => setHover(mq.matches)
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  return (
    <p className={`text-xs text-[#8E8E8E] ${className}`}>
      {hover ? 'Hover over a button to see what it does.' : 'Long-press a button to see what it does.'}
    </p>
  )
}
