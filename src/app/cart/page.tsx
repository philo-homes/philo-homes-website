'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CheckSquare, Square } from 'lucide-react'
import Shell from '@/components/Shell'
import { Button } from '@/components/Section'
import Img from '@/components/Img'
import { toast } from '@/components/Toast'
import { useCart } from '@/context/CartContext'
import { formatPrice } from '@/lib/format'

// The app's CartPanel: every line ticked by default, Select All, "Delete (n)"
// for the ticked lines, lines the store no longer sells flagged and left out,
// and Checkout (n) for the ticked lines only. The web cart lives on the
// server, so the unticked lines step aside under "Saved for later" and can be
// moved back after the order.
export default function CartPage() {
  const { cart, update, remove, removeMany, busy, unavailable, removeUnavailable, saved, saveForLater, moveToCart, dropSaved } = useCart()
  const router = useRouter()
  const items = useMemo(() => cart?.items ?? [], [cart])
  const [deselected, setDeselected] = useState<Set<string>>(new Set())

  const available = items.filter((li) => !unavailable.has(li.id))
  const selected = available.filter((li) => !deselected.has(li.id))
  const allSelected = available.length > 0 && selected.length === available.length
  const selectedCount = selected.reduce((n, li) => n + li.quantity, 0)
  const selectedTotal = selected.reduce((s, li) => s + li.unit_price * li.quantity, 0)
  const unavailableLines = items.filter((li) => unavailable.has(li.id))
  const totalCount = items.reduce((n, li) => n + li.quantity, 0)

  const toggle = (id: string) =>
    setDeselected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const toggleAll = () => setDeselected(allSelected ? new Set(items.map((li) => li.id)) : new Set())

  const deleteSelected = async () => {
    const n = selected.length
    if (n === 0) return
    if (!window.confirm(`${n === 1 ? 'Delete this item?' : `Delete ${n} items?`}\n\n${n === 1 ? 'It is removed from your cart.' : 'They are removed from your cart.'}`)) return
    await removeMany(selected.map((li) => li.id))
  }

  const checkout = async () => {
    if (selected.length === 0) return
    if (unavailableLines.length > 0) {
      toast.error('Remove the unavailable items from your bag first.')
      return
    }
    const unticked = available.filter((li) => deselected.has(li.id))
    if (unticked.length > 0) {
      if (!window.confirm(`Check out the ${selected.length === 1 ? 'ticked item' : `${selected.length} ticked items`} only?\n\nThe ${unticked.length === 1 ? 'other item is' : `other ${unticked.length} items are`} kept under Saved for later; you can move them back after your order.`)) return
      await saveForLater(unticked.map((li) => li.id))
      setDeselected(new Set())
    }
    router.push('/checkout')
  }

  return (
    <Shell>
      <h1 className="text-3xl mb-8" style={{ fontFamily: "'Henry Trial', serif" }}>Cart ({totalCount} {totalCount === 1 ? 'item' : 'items'})</h1>
      {items.length === 0 && saved.length === 0 ? (
        <p className="text-sm text-[#4B4B4B]">Your cart is empty. <Link href="/shop" className="underline">Browse the shop</Link>.</p>
      ) : (
        <div className="grid md:grid-cols-12 gap-10">
          <div className="md:col-span-8">
            {items.length === 0 ? (
              <p className="text-sm text-[#4B4B4B]">Your cart is empty. <Link href="/shop" className="underline">Browse the shop</Link>.</p>
            ) : (
              <>
                {unavailableLines.length > 0 && (
                  <div className="bg-[#FCF9F2] p-4 text-xs text-[#4B4B4B] mb-4">
                    {unavailableLines.length === 1 ? 'This item is no longer available and was left out of checkout: ' : 'These items are no longer available and were left out of checkout: '}
                    {unavailableLines.map((li) => li.product_title ?? li.title).join(', ')}.{' '}
                    <button onClick={removeUnavailable} disabled={busy} className="underline">Remove from bag</button>
                  </div>
                )}
                <div className="flex items-center justify-between py-2 border-b border-[#e8e4dc] text-sm">
                  <button onClick={toggleAll} className="flex items-center gap-2" disabled={available.length === 0}>
                    {allSelected ? <CheckSquare size={20} className="text-[#D1903E]" /> : <Square size={20} className="text-[#CACACA]" />}
                    Select All
                  </button>
                  {selected.length > 0 && (
                    <button onClick={deleteSelected} disabled={busy} className="text-xs text-[#8E8E8E] hover:text-red-600" aria-label={`Delete ${selected.length} selected item${selected.length === 1 ? '' : 's'}`}>
                      Delete ({selected.length})
                    </button>
                  )}
                </div>
                <ul className="divide-y divide-[#e8e4dc]">
                  {items.map((li) => {
                    const gone = unavailable.has(li.id)
                    const on = !gone && !deselected.has(li.id)
                    return (
                      <li key={li.id} className={`py-4 flex gap-4 ${gone ? 'opacity-60' : ''}`}>
                        <button onClick={() => !gone && toggle(li.id)} className="shrink-0 self-center" aria-label={on ? 'Unselect' : 'Select'} disabled={gone}>
                          {on ? <CheckSquare size={20} className="text-[#D1903E]" /> : <Square size={20} className="text-[#CACACA]" />}
                        </button>
                        <div className="w-24 h-24 bg-[#F5F4F0] shrink-0 relative overflow-hidden">
                          {li.thumbnail && <Img src={li.thumbnail} sizes="96px" />}
                        </div>
                        <div className="flex-1">
                          <p className="text-sm">{li.product_title ?? li.title}</p>
                          <p className="text-xs text-[#4B4B4B]">{gone ? 'No longer available' : li.title}</p>
                          <p className="text-sm mt-1">{formatPrice(li.unit_price)}</p>
                          <div className="mt-2 flex items-center gap-3 text-sm">
                            {!gone && (
                              <div className="flex border border-[#e1e1e1]">
                                <button disabled={busy} onClick={() => update(li.id, li.quantity - 1)} className="px-2 py-1">−</button>
                                <span className="px-2 py-1">{li.quantity}</span>
                                <button disabled={busy} onClick={() => update(li.id, li.quantity + 1)} className="px-2 py-1">+</button>
                              </div>
                            )}
                            <button disabled={busy} onClick={() => remove(li.id)} className="text-xs text-[#8E8E8E] hover:text-red-600">Remove</button>
                          </div>
                        </div>
                        <p className="text-sm">{formatPrice(li.unit_price * li.quantity)}</p>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}

            {saved.length > 0 && (
              <div className="mt-10">
                <h2 className="text-lg mb-2" style={{ fontFamily: "'Henry Trial', serif" }}>Saved for later ({saved.length})</h2>
                <ul className="divide-y divide-[#e8e4dc]">
                  {saved.map((s, i) => (
                    <li key={`${s.variant_id}-${i}`} className="py-3 flex gap-4 items-center">
                      <div className="w-16 h-16 bg-[#F5F4F0] shrink-0 relative overflow-hidden">{s.thumbnail && <Img src={s.thumbnail} sizes="64px" />}</div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm truncate">{s.title}</p>
                        <p className="text-xs text-[#4B4B4B]">{formatPrice(s.unit_price)}{s.quantity > 1 ? ` × ${s.quantity}` : ''}</p>
                      </div>
                      <button disabled={busy} onClick={() => moveToCart(i)} className="text-xs underline">Move to cart</button>
                      <button disabled={busy} onClick={() => dropSaved(i)} className="text-xs text-[#8E8E8E] hover:text-red-600">Remove</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <aside className="md:col-span-4 bg-[#FCF9F2] p-6 h-fit">
            <h2 className="text-lg mb-4" style={{ fontFamily: "'Henry Trial', serif" }}>Cart Summary</h2>
            <dl className="text-sm space-y-2">
              <div className="flex justify-between"><dt>Items ({selectedCount})</dt><dd>{formatPrice(selectedTotal)}</dd></div>
              <div className="flex justify-between"><dt>Shipping</dt><dd>Calculated at checkout</dd></div>
              <div className="flex justify-between"><dt>Estimated tax</dt><dd>{formatPrice(cart?.tax_total ?? 0)}</dd></div>
              <div className="flex justify-between border-t border-[#e8e4dc] pt-2 font-medium"><dt>Estimated total</dt><dd>{formatPrice(selectedTotal + (cart?.tax_total ?? 0))}</dd></div>
            </dl>
            <Button className="w-full mt-6" onClick={checkout} disabled={busy || selected.length === 0}>
              Checkout ({selectedCount}) · {formatPrice(selectedTotal)}
            </Button>
            {available.length > selected.length && selected.length > 0 && <p className="text-[11px] text-[#8E8E8E] mt-2">Only the ticked items are checked out.</p>}
          </aside>
        </div>
      )}
    </Shell>
  )
}
