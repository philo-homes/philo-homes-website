'use client'
// Picking shop pieces for a room (the app's services/arrangePicks): while
// designing a room yourself, "Choose from the shop" opens the real shop in an
// arranging state. Cards get a "+" (then a − n + stepper); "Add n to room"
// turns the staged cards into picks, each copy its own piece (`sku#n`), and
// "Back to room" returns to the design, which places every pick that has a
// 3D model. One sitting of arranging; kept in sessionStorage so it survives
// the trip to /shop and back.

import { useSyncExternalStore } from 'react'
import { getProductById, Product } from './medusa'

export type PickProduct = { productId: string; sku: string | null; name: string; image: string | null; price: number | null; originalPrice: number | null }
export type ArrangePick = PickProduct & { id: string; sku: string; seq: number; modelUrl: string | null; category: string | null }
export type ArrangeSession = {
  roomId: string
  roomName: string
  /** Where "Back to room" goes (the design being arranged). */
  returnHref: string
  picks: ArrangePick[]
  /** Picks taken out of the room (still listed). */
  out: string[]
  /** Selected on cards, not yet added. */
  staged: Record<string, PickProduct & { copies: number }>
}

/** Only shop pieces in the room with a 3D model count; the room's own pieces do not. */
export const MAX_ARRANGE_PIECES = 8
export const ARRANGE_FULL_TEXT = `You can have up to ${MAX_ARRANGE_PIECES} pieces in the room. Take one out to add another.`

const KEY = 'ph_arrange_session'
const listeners = new Set<() => void>()
let cached: ArrangeSession | null | undefined

function read(): ArrangeSession | null {
  if (cached !== undefined) return cached
  try {
    const raw = typeof window !== 'undefined' ? window.sessionStorage.getItem(KEY) : null
    cached = raw ? (JSON.parse(raw) as ArrangeSession) : null
  } catch {
    cached = null
  }
  return cached
}
function write(s: ArrangeSession | null) {
  cached = s
  try {
    if (s) window.sessionStorage.setItem(KEY, JSON.stringify(s))
    else window.sessionStorage.removeItem(KEY)
  } catch {
    // storage blocked: the session lives in memory for this page
  }
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
const getServer = () => null

/** The arrange session, re-rendering on every change (null: not arranging). */
export const useArrangeSession = () => useSyncExternalStore(subscribe, read, getServer)
export const getArrangeSession = read

export function startArrangeSession(roomId: string, roomName: string, returnHref: string) {
  const have = read()
  if (have && have.roomId === roomId) {
    write({ ...have, roomName, returnHref })
    return
  }
  write({ roomId, roomName, returnHref, picks: [], out: [], staged: {} })
}
export const endArrangeSession = () => write(null)

const update = (f: (s: ArrangeSession) => ArrangeSession) => {
  const s = read()
  if (s) write(f(s))
}

// ---- staged (selected on cards)

export const pickProductOf = (p: Product): PickProduct => ({
  productId: p.id,
  sku: p.variants?.[0]?.sku ?? null,
  name: p.title,
  image: p.images?.[0]?.url || p.thumbnail || null,
  price: p.variants?.[0]?.calculated_price?.calculated_amount ?? null,
  originalPrice: null,
})

export const stagedCopies = (s: ArrangeSession | null, productId: string) => s?.staged[productId]?.copies ?? 0
export const stagedTotal = (s: ArrangeSession | null) => Object.values(s?.staged ?? {}).reduce((n, x) => n + x.copies, 0)

export function setStagedCopies(p: PickProduct, copies: number) {
  update((s) => {
    const staged = { ...s.staged }
    if (copies <= 0) delete staged[p.productId]
    else staged[p.productId] = { ...p, copies }
    return { ...s, staged }
  })
}

// ---- picks (in the room)

export const inRoom = (s: ArrangeSession | null) => (s?.picks ?? []).filter((p) => !s!.out.includes(p.id))
export const inRoomOf = (s: ArrangeSession | null, productId: string) => inRoom(s).filter((p) => p.productId === productId).length
/** Pieces that count toward the limit: in the room, with a model. */
export const placedCount = (s: ArrangeSession | null) => inRoom(s).filter((p) => p.modelUrl).length

const skuCache: Record<string, string | null> = {}
const modelCache: Record<string, { url: string; category: string | null }> = {}

/** The product's catalog sku (the first variant's), looked up when the card did not carry one. */
async function resolveSku(p: PickProduct): Promise<string | null> {
  if (p.sku) return p.sku
  if (p.productId in skuCache) return skuCache[p.productId]
  const prod = await getProductById(p.productId)
  const sku = prod?.variants?.[0]?.sku ?? null
  skuCache[p.productId] = sku
  return sku
}
/** The piece's 3D model: the rooms-API catalog searched by name, matched on sku (only items with a model come back). */
async function resolveModel(token: string, sku: string, name: string): Promise<{ url: string; category: string | null } | null> {
  if (modelCache[sku]) return modelCache[sku]
  try {
    const r = await fetch(`/api/catalog?q=${encodeURIComponent(name)}`, { headers: { Authorization: `Bearer ${token}` } })
    if (!r.ok) return null
    const { items } = (await r.json()) as { items: Array<{ sku: string; model_3d_url: string; category?: string }> }
    const it = (items ?? []).find((x) => x.sku === sku)
    if (!it?.model_3d_url) return null
    modelCache[sku] = { url: it.model_3d_url, category: it.category ?? null }
    return modelCache[sku]
  } catch {
    return null
  }
}

export const ARRANGE_FULL = -1
/**
 * Put `copies` of a product in the room: each copy its own pick. Returns how
 * many were added, ARRANGE_FULL when the room is full, 0 when the product has
 * no sku (nothing is added). A sku without a model is listed but never placed.
 */
export async function addPick(token: string, p: PickProduct, copies = 1): Promise<number> {
  const sku = await resolveSku(p)
  if (!sku) return 0
  const model = await resolveModel(token, sku, p.name)
  const s = read()
  if (!s) return 0
  const space = model ? MAX_ARRANGE_PIECES - placedCount(s) : copies
  if (model && space <= 0) return ARRANGE_FULL
  const n = Math.min(copies, space)
  const seqs = s.picks.filter((x) => x.sku === sku).map((x) => x.seq)
  let seq = seqs.length ? Math.max(...seqs) : 0
  const fresh: ArrangePick[] = Array.from({ length: n }, () => {
    seq += 1
    return { ...p, sku, id: `${sku}#${seq}`, seq, modelUrl: model?.url ?? null, category: model?.category ?? null }
  })
  write({ ...s, picks: [...s.picks, ...fresh] })
  return n
}

/** "Add n to room": every staged card, in order, stopping at the first "full"; the staging is cleared. */
export async function addStaged(token: string): Promise<{ added: number; failed: number; full: boolean }> {
  const s = read()
  if (!s) return { added: 0, failed: 0, full: false }
  let added = 0
  let failed = 0
  let full = false
  for (const st of Object.values(s.staged)) {
    const n = await addPick(token, st, st.copies)
    if (n === ARRANGE_FULL) {
      full = true
      break
    }
    if (n === 0) failed += 1
    else added += n
  }
  update((cur) => ({ ...cur, staged: {} }))
  return { added, failed, full }
}

/** − on an in-room stepper: the newest copy of this product leaves the room (and the list). */
export function removeNewestOf(productId: string) {
  update((s) => {
    const mine = inRoom(s).filter((p) => p.productId === productId)
    const last = mine[mine.length - 1]
    if (!last) return s
    return { ...s, picks: s.picks.filter((p) => p.id !== last.id), out: s.out.filter((id) => id !== last.id) }
  })
}
export function removePick(id: string) {
  update((s) => ({ ...s, picks: s.picks.filter((p) => p.id !== id), out: s.out.filter((x) => x !== id) }))
}
export function setPickOut(id: string, out: boolean) {
  update((s) => ({ ...s, out: out ? (s.out.includes(id) ? s.out : [...s.out, id]) : s.out.filter((x) => x !== id) }))
}

export const pickLabel = (p: ArrangePick) => (p.seq > 1 ? `${p.name} ${p.seq}` : p.name)
