'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { toast } from '@/components/Toast'
import { Button } from '@/components/Section'
import Tip from '@/components/Tip'
import { lookupFurniture, ShopItem } from '@/lib/medusa'
import { formatPrice } from '@/lib/format'
import { SwapTemplate, templatesForRoom } from '@/lib/swapTemplates'

// Swap the whole room, the app's "Use a template" rail (RoomHomeScreen): the
// templates for this kind of room, each with its shop total and piece count,
// Details (its pieces) and Apply. Apply asks first, then starts a whole-room
// design the backend makes in about 5 minutes; its progress shows on the
// design's page.

export type TemplateUsed = { template_id: string; design_id: string; status: string }

export default function SwapTemplatesPanel({
  roomType,
  taskId,
  token,
  used,
  runInProgress,
  onStarted,
}: {
  roomType: string
  taskId: string
  token: string
  used: TemplateUsed[]
  runInProgress: boolean
  onStarted: (designId: string) => void
}) {
  const templates = useMemo(() => templatesForRoom(roomType), [roomType])
  const [shop, setShop] = useState<Record<string, ShopItem> | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  // Today's shop prices for every template's pieces, in one lookup.
  useEffect(() => {
    const skus = templates.flatMap((t) => t.skus)
    if (skus.length === 0) {
      setShop({})
      return
    }
    let live = true
    lookupFurniture(skus)
      .then((r) => live && setShop(r.items))
      .catch(() => live && setShop({}))
    return () => {
      live = false
    }
  }, [templates])

  const numbers = (t: SwapTemplate) => {
    if (!shop) return null
    const items = t.skus.map((s) => shop[s]).filter((it): it is ShopItem => !!it && it.purchasable && !!it.price)
    return { total: items.reduce((sum, it) => sum + it.price!.amount, 0), count: items.length }
  }

  const apply = async (t: SwapTemplate) => {
    const have = used.find((u) => u.template_id === t.id)
    if (have) {
      const running = have.status === 'RUNNING' || have.status === 'PREPARING'
      toast.info(running ? `A design of ${t.name} is being made for this room.` : `This room already has a design of ${t.name}.`)
      return
    }
    if (
      !window.confirm(
        `Apply ${t.name}?\n\nWe'll make a new design with ${t.name}'s pieces laid out in your room. It takes about 5 minutes; you can keep browsing meanwhile. Your real room is not changed. To get photos of it, open it in the 3D view and click Render photos.`,
      )
    )
      return
    setBusy(t.id)
    try {
      const r = await fetch('/api/designs/create', {
        method: 'POST',
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ task_id: taskId, kind: 'swap', template_id: t.id }),
      })
      const body = await r.json().catch(() => ({}))
      if (!r.ok) {
        toast.error(body?.message || 'Could not start the design.')
        return
      }
      toast.success(`Putting ${t.name} in your room. It takes about 5 minutes.`)
      onStarted(body.design_id)
    } catch {
      toast.error('Could not reach the design service.')
    } finally {
      setBusy(null)
    }
  }

  if (templates.length === 0) return <p className="text-sm text-[#4B4B4B] bg-[#FCF9F2] p-6">No templates for this kind of room yet.</p>

  return (
    <div>
      <p className="text-xs text-[#8E8E8E] mb-4">Replaces every piece, keeps your layout. About 5 minutes.</p>
      <ul className="space-y-6">
        {templates.map((t) => {
          const n = numbers(t)
          const can = t.skus.length > 0
          const have = used.find((u) => u.template_id === t.id)
          const haveRunning = have && (have.status === 'RUNNING' || have.status === 'PREPARING')
          const pieces = t.skus.map((s) => shop?.[s]).filter((it): it is ShopItem => !!it)
          return (
            <li key={t.id} className="border border-[#e8e4dc]">
              <div className="aspect-[16/9] bg-[#F5F4F0] overflow-hidden relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={t.image} alt="" className="w-full h-full object-cover" />
                {t.badge && <span className="absolute top-2 left-2 text-[10px] uppercase tracking-wider px-2 py-0.5 bg-white/90">{t.badge}</span>}
                {!can && <span className="absolute top-2 right-2 text-[10px] uppercase tracking-wider px-2 py-0.5 bg-[#E5C68C]">Coming soon</span>}
              </div>
              <div className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-base" style={{ fontFamily: "'Henry Trial', serif" }}>{t.name}</p>
                    <p className="text-xs text-[#4B4B4B]">{t.blurb}</p>
                  </div>
                  <p className="text-xs text-[#4B4B4B] text-right whitespace-nowrap">
                    {!can ? '' : !n ? 'Looking up…' : n.count === 0 ? 'Not in the shop yet' : <>{formatPrice(n.total)}<br />{n.count} piece{n.count === 1 ? '' : 's'}</>}
                  </p>
                </div>
                {open === t.id && (
                  <ul className="mt-3 divide-y divide-[#e8e4dc] border-t border-[#e8e4dc]">
                    {pieces.length === 0 && <li className="py-2 text-xs text-[#8E8E8E]">{shop ? 'None of its pieces are in the shop yet.' : 'Looking up…'}</li>}
                    {pieces.map((it) => (
                      <li key={it.sku} className="py-2 flex items-center gap-3">
                        <div className="w-10 h-10 bg-[#F5F4F0] shrink-0 overflow-hidden">
                          {it.thumbnail && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={it.thumbnail} alt="" className="w-full h-full object-cover" />
                          )}
                        </div>
                        <Link href={`/shop/${it.handle}`} className="flex-1 text-xs truncate hover:underline">{it.title}</Link>
                        <span className="text-xs text-[#4B4B4B]">{it.purchasable && it.price ? formatPrice(it.price.amount) : 'Not available'}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex items-center justify-between gap-3 mt-3">
                  <button className="text-xs underline" onClick={() => setOpen((o) => (o === t.id ? null : t.id))} disabled={!can}>
                    {open === t.id ? 'Hide details' : 'Details'}
                  </button>
                  {have ? (
                    <Link href={`/designs/${have.design_id}`} className="text-xs underline">{haveRunning ? 'Being applied · see the design' : 'Already a design · open it'}</Link>
                  ) : (
                    <Tip text={can ? `Apply ${t.name}: a new design with its pieces placed in your room, in about 5 minutes.` : 'This template has no shop pieces yet.'}>
                      <Button onClick={() => apply(t)} disabled={!can || busy !== null || runInProgress} className="py-1.5! px-4!">
                        {busy === t.id ? 'Starting…' : 'Apply'}
                      </Button>
                    </Tip>
                  )}
                </div>
                {runInProgress && !have && can && <p className="text-[11px] text-[#8E8E8E] mt-2">Still working on this room. Apply when its current design is done.</p>}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
