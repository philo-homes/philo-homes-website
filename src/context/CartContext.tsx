'use client'
/* eslint-disable @typescript-eslint/no-explicit-any */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { addLineItem, Cart, ensureCart, findUnavailableLineIds, getStoredCartId, readSavedForLater, removeLineItem, SavedLine, updateLineItem, writeSavedForLater } from '@/lib/medusa'
import { useAuth } from './AuthContext'
import { toast } from '@/components/Toast'

export type CartLineInput = { variantId: string; quantity: number; metadata?: Record<string, unknown> }

type CartState = {
  cart: Cart | null
  count: number
  busy: boolean
  /** metadata: e.g. { source: 'design', room_id, design_id }, as the app sets from a design. */
  add: (variantId: string, quantity?: number, metadata?: Record<string, unknown>) => Promise<boolean>
  /**
   * Several lines in one go (Shop this design). Added one after another — the
   * backend drops lines when they arrive at once — with no toast per line; the
   * caller says what happened. Lines that could not be added are returned.
   */
  addMany: (lines: CartLineInput[]) => Promise<{ added: number; failed: CartLineInput[] }>
  update: (lineId: string, quantity: number) => Promise<void>
  remove: (lineId: string) => Promise<void>
  /** Delete (n): the ticked lines, one after another. */
  removeMany: (lineIds: string[]) => Promise<void>
  refresh: () => Promise<void>
  setCart: (c: Cart | null) => void
  /** Lines the store no longer sells (left out of checkout), re-checked when the lines change. */
  unavailable: Set<string>
  /** The same check on demand (before taking payment). */
  checkAvailability: () => Promise<Set<string>>
  removeUnavailable: () => Promise<void>
  /** Lines set aside at checkout; Move to cart puts one back. */
  saved: SavedLine[]
  saveForLater: (lineIds: string[]) => Promise<void>
  moveToCart: (index: number) => Promise<void>
  dropSaved: (index: number) => Promise<void>
}

const CartContext = createContext<CartState | null>(null)

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { customer, loading: authLoading } = useAuth()
  const [cart, setCart] = useState<Cart | null>(null)
  const [busy, setBusy] = useState(false)
  const [unavailable, setUnavailable] = useState<Set<string>>(new Set())
  const [saved, setSaved] = useState<SavedLine[]>([])
  const checkRun = useRef(0)

  const refresh = useCallback(async () => {
    // A signed-out visitor with no cart yet gets one lazily on first add,
    // not just for opening the site.
    if (!customer && !getStoredCartId()) {
      setCart(null)
      return
    }
    try {
      setCart(await ensureCart(customer))
    } catch {
      setCart(null)
    }
  }, [customer])

  useEffect(() => {
    if (!authLoading) refresh()
  }, [authLoading, refresh])

  useEffect(() => {
    if (!authLoading) setSaved(readSavedForLater(customer))
  }, [authLoading, customer])

  // Availability: whenever the set of lines changes (the app re-checks on
  // every change and when the cart opens). A newer run wins over an older one.
  const lineKey = (cart?.items ?? []).map((i) => `${i.id}:${i.variant_id}`).sort().join(',')
  const checkAvailability = useCallback(async () => {
    const items = cart?.items ?? []
    const run = ++checkRun.current
    const gone = items.length ? await findUnavailableLineIds(items) : new Set<string>()
    if (run === checkRun.current) setUnavailable(gone)
    return gone
  }, [cart])
  useEffect(() => {
    checkAvailability()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineKey])

  const add = useCallback(async (variantId: string, quantity = 1, metadata?: Record<string, unknown>) => {
    setBusy(true)
    try {
      const c = cart ?? (await ensureCart(customer))
      setCart(await addLineItem(c.id, variantId, quantity, metadata))
      toast.success('Added to cart')
      return true
    } catch (e: any) {
      // e.g. out of stock, variant without a price, backend down
      toast.error(e?.message || 'Could not add to cart.')
      return false
    } finally {
      setBusy(false)
    }
  }, [cart, customer])

  const addMany = useCallback(async (lines: CartLineInput[]) => {
    const failed: CartLineInput[] = []
    let added = 0
    if (lines.length === 0) return { added, failed }
    setBusy(true)
    try {
      let c = cart ?? (await ensureCart(customer))
      for (const line of lines) {
        try {
          c = await addLineItem(c.id, line.variantId, line.quantity, line.metadata)
          added += 1
        } catch {
          failed.push(line)
        }
      }
      setCart(c)
    } catch {
      // no cart at all (backend down): nothing was added
      return { added: 0, failed: lines }
    } finally {
      setBusy(false)
    }
    return { added, failed }
  }, [cart, customer])

  const update = useCallback(async (lineId: string, quantity: number) => {
    if (!cart) return
    setBusy(true)
    try {
      setCart(quantity <= 0 ? await removeLineItem(cart.id, lineId) : await updateLineItem(cart.id, lineId, quantity))
    } catch (e: any) {
      toast.error(e?.message || 'Could not update the cart.')
    } finally {
      setBusy(false)
    }
  }, [cart])

  const remove = useCallback(async (lineId: string) => {
    if (!cart) return
    setBusy(true)
    try {
      setCart(await removeLineItem(cart.id, lineId))
    } catch (e: any) {
      toast.error(e?.message || 'Could not remove the item.')
    } finally {
      setBusy(false)
    }
  }, [cart])

  const removeMany = useCallback(async (lineIds: string[]) => {
    if (!cart || lineIds.length === 0) return
    setBusy(true)
    try {
      let c: Cart = cart
      for (const id of lineIds) {
        try {
          c = await removeLineItem(c.id, id)
        } catch {
          // already gone
        }
      }
      setCart(c)
    } finally {
      setBusy(false)
    }
  }, [cart])

  const removeUnavailable = useCallback(() => removeMany(Array.from(unavailable)), [removeMany, unavailable])

  const persistSaved = useCallback(async (next: SavedLine[]) => {
    setSaved(next)
    await writeSavedForLater(customer, next)
  }, [customer])

  const saveForLater = useCallback(async (lineIds: string[]) => {
    if (!cart) return
    const lines = cart.items.filter((i) => lineIds.includes(i.id))
    if (lines.length === 0) return
    const now = new Date().toISOString()
    const next: SavedLine[] = [
      ...lines.map((i) => ({ variant_id: i.variant_id, quantity: i.quantity, title: i.product_title ?? i.title, thumbnail: i.thumbnail ?? null, unit_price: i.unit_price, product_handle: i.product_handle, metadata: i.metadata ?? null, savedAt: now })),
      ...saved.filter((s) => !lines.some((i) => i.variant_id === s.variant_id)),
    ]
    await removeMany(lines.map((i) => i.id))
    await persistSaved(next)
  }, [cart, saved, removeMany, persistSaved])

  const moveToCart = useCallback(async (index: number) => {
    const line = saved[index]
    if (!line) return
    setBusy(true)
    try {
      const c = cart ?? (await ensureCart(customer))
      setCart(await addLineItem(c.id, line.variant_id, line.quantity, line.metadata ?? undefined))
      await persistSaved(saved.filter((_, i) => i !== index))
    } catch (e: any) {
      toast.error(e?.message || 'This piece could not be put back in the cart.')
    } finally {
      setBusy(false)
    }
  }, [saved, cart, customer, persistSaved])

  const dropSaved = useCallback((index: number) => persistSaved(saved.filter((_, i) => i !== index)), [saved, persistSaved])

  const count = useMemo(() => (cart?.items ?? []).reduce((n, i) => n + i.quantity, 0), [cart])
  const value = useMemo(
    () => ({ cart, count, busy, add, addMany, update, remove, removeMany, refresh, setCart, unavailable, checkAvailability, removeUnavailable, saved, saveForLater, moveToCart, dropSaved }),
    [cart, count, busy, add, addMany, update, remove, removeMany, refresh, unavailable, checkAvailability, removeUnavailable, saved, saveForLater, moveToCart, dropSaved],
  )
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export function useCart() {
  const ctx = useContext(CartContext)
  if (!ctx) throw new Error('useCart must be used within CartProvider')
  return ctx
}
