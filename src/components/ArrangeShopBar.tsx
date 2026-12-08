'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Plus } from 'lucide-react'
import { toast } from '@/components/Toast'
import { useAuth } from '@/context/AuthContext'
import { addPick, addStaged, ARRANGE_FULL, ARRANGE_FULL_TEXT, endArrangeSession, inRoom, inRoomOf, pickProductOf, removeNewestOf, setStagedCopies, stagedCopies, stagedTotal, useArrangeSession } from '@/lib/arrange'
import type { Product } from '@/lib/medusa'

// The app's ArrangeShopBar: while arranging a room, a bar at the bottom of the
// shop. On lists: "Add n to room" for the staged cards and "Back to room (n)".
// On a product page: "Add to room", or "− In my room: n +" once it is there.

export default function ArrangeShopBar({ product }: { product?: Product }) {
  const s = useArrangeSession()
  const { token } = useAuth()
  const [busy, setBusy] = useState(false)
  if (!s) return null
  const staged = stagedTotal(s)
  const back = (
    <Link href={s.returnHref} className="h-11 px-5 inline-flex items-center border border-[#10182B] text-sm bg-white hover:bg-[#10182B] hover:text-white">
      Back to room ({inRoom(s).length})
    </Link>
  )

  const addOne = async () => {
    if (!product || !token) return
    setBusy(true)
    try {
      const n = await addPick(token, pickProductOf(product), 1)
      if (n === ARRANGE_FULL) toast.error(ARRANGE_FULL_TEXT)
      else if (n === 0) toast.error('This piece could not be added to your room')
    } finally {
      setBusy(false)
    }
  }
  const addAllStaged = async () => {
    if (!token) return
    setBusy(true)
    try {
      const r = await addStaged(token)
      if (r.full) toast.error(ARRANGE_FULL_TEXT)
      else if (r.failed === 1) toast.error('This piece could not be added to your room')
      else if (r.failed > 1) toast.error(`${r.failed} pieces could not be added to your room`)
      if (r.added > 0) toast.success(`Added ${r.added} to your room`)
    } finally {
      setBusy(false)
    }
  }

  const n = product ? inRoomOf(s, product.id) : 0
  return (
    <div className="fixed bottom-4 left-0 right-0 z-40 pointer-events-none">
      <div className="max-w-7xl mx-auto px-6 flex flex-wrap justify-end gap-3 pointer-events-auto">
        <span className="hidden md:inline-flex items-center gap-2 text-xs text-white bg-[#10182B]/90 pl-3 pr-2 h-11 rounded-full">
          Arranging {s.roomName}
          <button onClick={() => { if (inRoom(s).length === 0 || window.confirm('Stop arranging? The pieces you picked but did not save are dropped.')) endArrangeSession() }} className="text-white/70 hover:text-white underline" title="Stop arranging and shop normally">Stop</button>
        </span>
        {product ? (
          n > 0 ? (
            <div className="h-11 inline-flex items-center bg-[#F5F4F0] border border-[#e1e1e1] text-sm">
              <button className="px-4 h-full" onClick={() => removeNewestOf(product.id)} aria-label="One fewer in my room">−</button>
              <span className="px-2">In my room: {n}</span>
              <button className="px-4 h-full" onClick={addOne} disabled={busy} aria-label="One more in my room">+</button>
            </div>
          ) : (
            <button onClick={addOne} disabled={busy || !product.variants?.[0]?.sku} className="h-11 px-5 bg-[#D1903E] text-white text-sm hover:bg-[#C37933] disabled:opacity-50">
              {product.variants?.[0]?.sku ? 'Add to room' : 'Not available'}
            </button>
          )
        ) : (
          staged > 0 && (
            <button onClick={addAllStaged} disabled={busy} className="h-11 px-5 bg-[#D1903E] text-white text-sm hover:bg-[#C37933] disabled:opacity-50">
              {busy ? 'Adding…' : `Add ${staged} to room`}
            </button>
          )
        )}
        {back}
      </div>
    </div>
  )
}

/** The card's bottom-right control while arranging: "+", then a staged − n + stepper, or the in-room − n + once added. */
export function ArrangeCardControl({ product }: { product: Product }) {
  const s = useArrangeSession()
  const { token } = useAuth()
  if (!s) return null
  const have = inRoomOf(s, product.id)
  const staged = stagedCopies(s, product.id)
  const p = pickProductOf(product)
  if (have > 0) {
    return (
      <div className="inline-flex items-center bg-[#F5F4F0] border border-[#e1e1e1] text-xs rounded-full">
        <button className="px-2.5 py-1" onClick={() => removeNewestOf(product.id)} aria-label="One fewer in my room">−</button>
        <span>{have}</span>
        <button className="px-2.5 py-1" onClick={async () => { if (!token) return; const n = await addPick(token, p, 1); if (n === ARRANGE_FULL) toast.error(ARRANGE_FULL_TEXT); else if (n === 0) toast.error('This piece could not be added to your room') }} aria-label="One more in my room">+</button>
      </div>
    )
  }
  if (staged > 0) {
    return (
      <div className="inline-flex items-center bg-[#10182B] text-white text-xs rounded-full">
        <button className="px-2.5 py-1" onClick={() => setStagedCopies(p, staged - 1)} aria-label="One fewer">−</button>
        <span>{staged}</span>
        <button className="px-2.5 py-1" onClick={() => setStagedCopies(p, staged + 1)} aria-label="One more">+</button>
      </div>
    )
  }
  return (
    <button onClick={() => setStagedCopies(p, 1)} className="w-7 h-7 rounded-full bg-[#D1903E] text-white flex items-center justify-center hover:bg-[#C37933]" aria-label="Pick for my room" title="Pick for my room">
      <Plus size={16} />
    </button>
  )
}
