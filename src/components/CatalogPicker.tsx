'use client'

import { useEffect, useState } from 'react'
import { formatPrice } from '@/lib/format'
import type { CatalogItem } from '@/lib/designs'

// The shop pieces with a 3D model (GET /api/catalog), to place in a room: the
// modal the design page uses for "Add furniture".
export default function CatalogPicker({ token, roomType, title = 'Add furniture to this room', onPick, onClose }: { token: string; roomType?: string | null; title?: string; onPick: (c: CatalogItem) => void; onClose: () => void }) {
  const [items, setItems] = useState<CatalogItem[] | null>(null)
  const [q, setQ] = useState('')

  useEffect(() => {
    const qs = roomType ? `?room_type=${encodeURIComponent(roomType)}` : ''
    fetch(`/api/catalog${qs}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((r) => setItems(r.items ?? []))
      .catch(() => setItems([]))
  }, [token, roomType])

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white w-full max-w-3xl max-h-[80vh] overflow-auto p-6" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg" style={{ fontFamily: "'Henry Trial', serif" }}>{title}</h2>
          <button onClick={onClose} className="text-sm underline">Close</button>
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the catalog…" className="w-full border border-[#e1e1e1] px-3 py-2 text-sm mb-4" />
        {items === null ? (
          <p className="text-sm text-[#8E8E8E]">Loading…</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-[#8E8E8E]">No pieces with a 3D model for this room yet.</p>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {items.filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase())).map((c) => (
              <button key={c.sku} onClick={() => onPick(c)} className="text-left group">
                <div className="aspect-square bg-[#F5F4F0] overflow-hidden">
                  {c.image_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.image_url} alt="" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                  )}
                </div>
                <p className="text-sm mt-1 truncate">{c.name}</p>
                <p className="text-xs text-[#4B4B4B]">{c.price != null ? formatPrice(c.price) : ''}</p>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
