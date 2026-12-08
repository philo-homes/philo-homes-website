'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'
import { toast } from '@/components/Toast'
import { Button } from '@/components/Section'
import { useCart } from '@/context/CartContext'
import { lookupFurniture, ShopItem } from '@/lib/medusa'
import { formatPrice } from '@/lib/format'

// "Shop this design", the app's DesignShopSheet: the design's shop pieces
// grouped by sku with today's shop price and availability, one "Add all to
// cart" button. The room's own pieces (scan nodes) never appear here; the
// caller passes only catalog pieces still in the design.

/** One catalog piece in the design (scene.json furnitureUrls, or a piece placed here). */
export type ShopPiece = { sku: string; name?: string | null; image?: string | null }

type Row = { sku: string; count: number; name: string | null; image: string | null }

export default function DesignShopSheet({
  pieces,
  designId,
  roomId,
  onClose,
}: {
  pieces: ShopPiece[]
  designId: string
  roomId?: string | null
  onClose: () => void
}) {
  const { addMany, busy } = useCart()
  const [shop, setShop] = useState<Record<string, ShopItem> | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [dropped, setDropped] = useState<string[]>([]) // skus left out of this purchase only
  const [adding, setAdding] = useState(false)

  // One row per sku, counted (two of the same chair -> "x2", quantity 2).
  const rows = useMemo(() => {
    const bySku: Record<string, Row> = {}
    for (const p of pieces) {
      const r = bySku[p.sku] ?? (bySku[p.sku] = { sku: p.sku, count: 0, name: p.name ?? null, image: p.image ?? null })
      r.count += 1
      r.name ??= p.name ?? null
      r.image ??= p.image ?? null
    }
    return Object.values(bySku)
  }, [pieces])

  useEffect(() => {
    let live = true
    setFailed(false)
    lookupFurniture(rows.map((r) => r.sku))
      .then((res) => live && setShop(res.items))
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [rows, attempt])

  const visible = rows.filter((r) => !dropped.includes(r.sku))
  const buyable = shop ? visible.filter((r) => shop[r.sku]?.purchasable && shop[r.sku]?.price) : []
  const total = buyable.reduce((sum, r) => sum + (shop![r.sku].price!.amount * r.count), 0)
  const currency = buyable[0] ? shop![buyable[0].sku].price!.currency_code.toUpperCase() : 'USD'

  const drop = (sku: string) => {
    const next = [...dropped, sku]
    if (rows.every((r) => next.includes(r.sku))) {
      toast.info("You've removed all items. Nothing was added to your cart.")
      onClose()
      return
    }
    setDropped(next)
  }

  const addAll = async () => {
    if (!shop || buyable.length === 0) return
    setAdding(true)
    try {
      const meta = { source: 'design', design_id: designId, ...(roomId ? { room_id: roomId } : {}) }
      const { added, failed: notAdded } = await addMany(buyable.map((r) => ({ variantId: shop[r.sku].variant_id, quantity: r.count, metadata: meta })))
      if (added === 0) {
        toast.error('Could not reach the shop. Try again.')
        return
      }
      const n = buyable.filter((r) => !notAdded.some((l) => l.variantId === shop[r.sku].variant_id)).reduce((s, r) => s + r.count, 0)
      toast.success(`Added ${n} piece${n === 1 ? '' : 's'} to your cart${notAdded.length ? ` · ${notAdded.length} could not be added` : ''}`)
      onClose()
    } finally {
      setAdding(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-white w-full max-w-lg max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Shop this design">
        <div className="flex items-center justify-between px-6 pt-6 pb-3">
          <div>
            <h2 className="text-lg" style={{ fontFamily: "'Henry Trial', serif" }}>Shop this design</h2>
            <p className="text-xs text-[#8E8E8E] mt-0.5">Today&apos;s shop prices. Take a piece off this list with its ×; the design keeps it.</p>
          </div>
          <button onClick={onClose} className="text-sm underline">Close</button>
        </div>

        <div className="overflow-auto px-6 flex-1">
          {failed ? (
            <div className="py-10 text-center">
              <p className="text-sm text-[#4B4B4B]">The shop could not be reached.</p>
              <button className="underline text-sm mt-2" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
            </div>
          ) : (
            <ul className="divide-y divide-[#e8e4dc]">
              {visible.map((r) => {
                const it = shop?.[r.sku]
                const img = it?.thumbnail || r.image
                const state = !shop ? 'loading' : !it || !it.purchasable ? 'unavailable' : it.in_stock === false ? 'made-to-order' : 'ok'
                return (
                  <li key={r.sku} className={`py-3 flex gap-3 items-center ${state === 'unavailable' ? 'opacity-60' : ''}`}>
                    <div className="w-14 h-14 bg-[#F5F4F0] shrink-0 overflow-hidden">
                      {img && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={img} alt="" className="w-full h-full object-cover" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm truncate">
                        {it ? <Link href={`/shop/${it.handle}`} className="hover:underline">{it.title}</Link> : r.name ?? r.sku}
                        {r.count > 1 && <span className="ml-1 text-xs text-[#8E8E8E]">×{r.count}</span>}
                      </p>
                      <p className="text-xs text-[#4B4B4B]">
                        {state === 'loading' && 'Looking up…'}
                        {state === 'unavailable' && 'Not available'}
                        {state === 'made-to-order' && `${formatPrice(it!.price!.amount, it!.price!.currency_code.toUpperCase())} · Made to order`}
                        {state === 'ok' && formatPrice(it!.price!.amount, it!.price!.currency_code.toUpperCase())}
                      </p>
                    </div>
                    <button onClick={() => drop(r.sku)} className="p-1 text-[#8E8E8E] hover:text-[#10182B]" aria-label="Leave this piece out" title="Leave this piece out of this purchase">
                      <X size={16} />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        <div className="px-6 py-4 border-t border-[#e8e4dc]">
          <Button className="w-full" onClick={addAll} disabled={!shop || failed || adding || busy || buyable.length === 0}>
            {!shop && !failed ? 'Looking up prices…' : buyable.length === 0 ? 'Nothing here is for sale yet' : adding ? 'Adding…' : `Add all to cart · ${formatPrice(total, currency)}`}
          </Button>
          {shop && buyable.length > 0 && buyable.length < visible.length && (
            <p className="text-[11px] text-[#8E8E8E] mt-2 text-center">Pieces marked &ldquo;Not available&rdquo; are left out.</p>
          )}
        </div>
      </div>
    </div>
  )
}
