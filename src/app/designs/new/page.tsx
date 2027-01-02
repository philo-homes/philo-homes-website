'use client'
/* eslint-disable @typescript-eslint/no-explicit-any */

// A new Replace a piece / Add a piece design, the app's way (philo-homes-mobile
// useRoomDesigns confirmReplace / chooseReplacement / saveReplaceDesign and
// findAddPieces / placing / savePlacing):
//  - Replace: pick pieces of the room, get shop suggestions for each, try one
//    in the 3D room (swapped in place), then Save Design: a manual design
//    named "Replace: …" with the scene as it stands.
//  - Add: pick up to 3 kinds of furniture, get suggestions, place one in the
//    3D room yourself, then save it into its single_item design.
//  - Swap the whole room ("Use a template"): pick a template; the backend
//    places its pieces in the room in about 5 minutes (SwapTemplatesPanel).
//  - Whole room: a theme or a Reference Style photo; the AI furnishes the room
//    and renders it in 20–30 minutes (WholeRoomPanel).
//  - Design myself (the app's Arrange myself): the room as scanned in edit
//    mode, its own pieces movable or removable, shop pieces placed from the
//    catalog; Save makes a manual design with that scene (saveArrangement).
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { useRouter, useSearchParams } from 'next/navigation'
import { Plus, RotateCcw, RotateCw, Trash2 } from 'lucide-react'
import Shell from '@/components/Shell'
import { Button } from '@/components/Section'
import Tip from '@/components/Tip'
import { toast } from '@/components/Toast'
import SwapTemplatesPanel, { type TemplateUsed } from '@/components/SwapTemplatesPanel'
import { keepPendingGuestDesign, keepPendingGuestWholeRoom } from '@/lib/guest'
import { endArrangeSession, getArrangeSession, inRoom, setPickOut, startArrangeSession, useArrangeSession } from '@/lib/arrange'
import WholeRoomPanel from '@/components/WholeRoomPanel'
import CatalogPicker from '@/components/CatalogPicker'
import { useAuth } from '@/context/AuthContext'
import { formatPrice } from '@/lib/format'
import { DESIGN_MODES, roomTypeLabel } from '@/lib/designModes'
import type { Candidate, CatalogItem, RoomFurniturePiece, SingleItemResult } from '@/lib/designs'
import type { AppViewerHandle, ViewerEvent, ViewerSceneData, ViewerSceneExport } from '@/components/AppViewer'

const AppViewer = dynamic(() => import('@/components/AppViewer'), { ssr: false, loading: () => <div className="w-full aspect-[16/10] bg-[#f5f5f5]" /> })

type Start = {
  room: { room_id: string; name: string | null; room_type: string; designs_supported: boolean }
  task_id: string
  room_url: string | null
  room_length: number | null
  room_width: number | null
  room_furniture: RoomFurniturePiece[]
  /** Every piece the room came with (Design myself: movable and deletable). */
  room_pieces?: RoomFurniturePiece[]
  categories: string[]
  /** Swap: templates this room already has a design of, and whether a run is going. */
  templates_used?: TemplateUsed[]
  run_in_progress?: boolean
  /** Whole room: a Reference Style photo may be used. */
  custom_style_available?: boolean
}
type Made = { design_id: string; status: string; version: number; result: SingleItemResult | null; error: string | null }

// One piece of the room being replaced (the app's replaceDesign[key] + its choice).
type Row = {
  kind: string // '' = the same kind
  phase: 'idle' | 'finding' | 'done' | 'error'
  message?: string
  candidates: Candidate[]
  chosen?: Candidate
  /** templateSwap: null while the piece loads, then whether it fits. */
  swapOk?: boolean | null
}

const POLL_MS = 10000
const ROTATIONS = [
  [-90, 'Turn left 90°'],
  [-15, 'Turn left 15°'],
  [15, 'Turn right 15°'],
  [90, 'Turn right 90°'],
] as const
const chip = (on = false) => `shadow px-3 py-1.5 text-xs rounded-full ${on ? 'bg-[#10182B] text-white' : 'bg-white/95 text-[#1F1F1F]'}`
const pieceLabel = (s: string) => {
  const words = s.replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
const skuOf = (viewerId: string) => viewerId.replace(/#.*$/, '')
const authed = (token: string, init?: RequestInit): RequestInit => ({
  ...init,
  cache: 'no-store',
  headers: { Authorization: `Bearer ${token}`, ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
})
async function json(r: Response) {
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(body?.message || 'Something went wrong.'), { code: body?.code })
  return body
}

/** Start a single_item design and wait for its suggestions (it may be PREPARING first). */
async function makeSuggestions(token: string, body: Record<string, unknown>, live: () => boolean): Promise<Made> {
  let d: Made = await json(await fetch('/api/designs/create', authed(token, { method: 'POST', body: JSON.stringify(body) })))
  const until = Date.now() + 5 * 60 * 1000
  while ((d.status === 'PREPARING' || d.status === 'RUNNING') && Date.now() < until && live()) {
    await new Promise((r) => setTimeout(r, POLL_MS))
    d = await json(await fetch(`/api/designs/${d.design_id}?lite=1`, authed(token)))
  }
  if (d.status === 'FAILED') throw new Error(d.error || 'Could not find suggestions this time.')
  if (d.status !== 'COMPLETE') throw new Error('Still looking. Try again in a few minutes.')
  return d
}

const candidatesOf = (r: SingleItemResult | null) => r?.candidates ?? r?.categories?.flatMap((g) => g.candidates) ?? []

function CandidateCard({ c, on, note, onClick, badge }: { c: Candidate; on: boolean; note?: string; badge?: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`text-left group border ${on ? 'border-[#10182B]' : 'border-transparent'} p-1`}>
      <div className="aspect-square bg-[#F5F4F0] overflow-hidden relative">
        {c.image_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.image_url} alt="" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
        )}
        {badge && <span className="absolute top-1 left-1 text-[9px] uppercase tracking-wider px-1.5 py-0.5 bg-[#E5C68C]">{badge}</span>}
      </div>
      <p className="text-xs mt-1 line-clamp-2">{c.name}</p>
      <p className="text-xs text-[#4B4B4B]">
        {c.price != null ? formatPrice(c.price) : ''}
        {c.original_price != null && c.price != null && c.original_price > c.price && <span className="line-through text-[#8E8E8E] ml-1">{formatPrice(c.original_price)}</span>}
      </p>
      {note && <p className="text-[11px] text-[#8E8E8E]">{note}</p>}
    </button>
  )
}

function NewDesign() {
  const params = useSearchParams()
  const router = useRouter()
  const roomId = params.get('room') ?? ''
  const wanted = params.get('mode')
  const mode: 'replace' | 'add' | 'swap' | 'whole' | 'manual' = wanted === 'add' || wanted === 'swap' || wanted === 'whole' || wanted === 'manual' ? wanted : 'replace'
  const { customer, token, loading, isGuest } = useAuth()
  const viewer = useRef<AppViewerHandle>(null)
  const [start, setStart] = useState<Start | null>(null)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [cut, setCut] = useState({ ceiling: true, walls: false })
  const [saving, setSaving] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true // set again: React's dev double mount runs the cleanup once
    return () => void (alive.current = false)
  }, [])

  // Replace a piece.
  const [rows, setRows] = useState<Record<number, Row>>({})
  const [active, setActive] = useState<number | null>(null)
  const rowsRef = useRef(rows)
  rowsRef.current = rows

  // Add a piece.
  const [kinds, setKinds] = useState<string[]>([])
  const [finding, setFinding] = useState(false)
  const [addDesign, setAddDesign] = useState<Made | null>(null)
  const [placing, setPlacing] = useState<{ id: string; c: Candidate; shown: boolean } | null>(null)
  const placingRef = useRef(placing)
  placingRef.current = placing

  // Design myself.
  const [picker, setPicker] = useState(false)
  const [added, setAdded] = useState<Record<string, CatalogItem>>({}) // viewer id -> the catalog piece placed
  const [removedHere, setRemovedHere] = useState<string[]>([]) // viewer ids / 'node:N' deleted
  const [selected, setSelected] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const addSeq = useRef(0)
  const arrange = useArrangeSession()
  const myHref = `/designs/new?room=${roomId}&mode=manual`
  const arrangingHere = mode === 'manual' && !!arrange && arrange.returnHref === myHref
  const placedPicks = useRef<Set<string>>(new Set())

  useEffect(() => {
    if (!token || !roomId) return
    fetch(`/api/rooms/${roomId}/start`, authed(token))
      .then(json)
      .then((s: Start) => setStart(s))
      .catch((e) => setError(e.message))
  }, [token, roomId])

  const sceneData = useMemo<ViewerSceneData | null>(() => {
    if (!start?.room_url) return null
    return {
      environment: 'studio',
      frame: 'pipeline',
      items: [{ id: 'room', name: 'room.glb', url: start.room_url, lit: true, zUp: true, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], hiddenNodes: [] }],
    }
  }, [start])

  useEffect(() => {
    if (ready) viewer.current?.setRoomCut(cut)
  }, [cut, ready])

  // Back from the shop (Design myself): every pick in the room with a model is placed, once.
  useEffect(() => {
    if (!ready || !arrangingHere || !arrange) return
    for (const p of inRoom(arrange)) {
      if (!p.modelUrl || placedPicks.current.has(p.id)) continue
      placedPicks.current.add(p.id)
      setAdded((prev) => ({ ...prev, [p.id]: { sku: p.sku, name: p.name, category: p.category ?? '', price: p.price, original_price: p.originalPrice, image_url: p.image, model_3d_url: p.modelUrl! } }))
      viewer.current?.setEditMode(true)
      viewer.current?.placeItem({ id: p.id, url: p.modelUrl, klass: 'floor' })
      setDirty(true)
    }
  }, [ready, arrangingHere, arrange])

  // Design myself: edit mode with the room's own pieces as targets (sent again
  // a little later, as the design page does, in case the viewer was settling).
  useEffect(() => {
    if (!ready || mode !== 'manual' || !start) return
    const list = (start.room_pieces ?? start.room_furniture).map((p) => ({ node: p.node }))
    const send = () => {
      viewer.current?.setEditMode(true)
      viewer.current?.setArrangeTargets(list)
    }
    send()
    const timers = [1500, 4000].map((ms) => setTimeout(send, ms))
    return () => timers.forEach(clearTimeout)
  }, [ready, mode, start])

  // Replace: boxes around the room's pieces (a swapped one boxed on its
  // replacement), sent again a little later as the app does.
  const highlights = useMemo(() => {
    if (mode !== 'replace' || !start) return []
    return start.room_furniture.map((p) => {
      const r = rows[p.node]
      return r?.chosen && r.swapOk ? { key: `node:${p.node}`, item: `${r.chosen.sku}#${p.node}` } : { key: `node:${p.node}`, node: p.node }
    })
  }, [mode, start, rows])
  useEffect(() => {
    if (!ready || mode !== 'replace') return
    const send = () => viewer.current?.setPieceHighlights(highlights)
    send()
    const timers = [1500, 4000, 8000].map((ms) => setTimeout(send, ms))
    return () => timers.forEach(clearTimeout)
  }, [ready, mode, highlights])
  useEffect(() => {
    if (ready && mode === 'replace') viewer.current?.focusPiece(active == null ? null : `node:${active}`)
  }, [ready, mode, active])

  const onEvent = useCallback((e: ViewerEvent) => {
    const ev = e as any
    switch (ev.type) {
      case 'sceneReady':
        setReady(true)
        break
      case 'viewerReset':
        setReady(false)
        break
      case 'pieceTapped': {
        const m = /^node:(\d+)$/.exec(ev.key ?? '')
        setActive(m ? Number(m[1]) : null)
        break
      }
      case 'templateSwap': {
        const node = Number(String(ev.id).split('#')[1])
        const row = rowsRef.current[node]
        if (!row?.chosen || `${row.chosen.sku}#${node}` !== ev.id) break
        setRows((prev) => ({ ...prev, [node]: { ...prev[node], swapOk: !!ev.ok } }))
        if (!ev.ok) {
          toast.error(ev.reason === 'too_big' ? `${row.chosen.name} is too large for your room.` : `${row.chosen.name} could not be put in your room.`)
        }
        break
      }
      case 'placing':
      case 'placed':
        if (placingRef.current && ev.id === placingRef.current.id) setPlacing((p) => (p ? { ...p, shown: true } : p))
        break
      case 'placeFailed':
        if (placingRef.current && ev.id === placingRef.current.id) {
          toast.error('That piece could not be loaded.')
          setPlacing(null)
        }
        setAdded((prev) => {
          if (!(ev.id in prev)) return prev
          const next = { ...prev }
          delete next[ev.id]
          return next
        })
        break
      case 'selected':
        setSelected(ev.id ?? null)
        break
      case 'confirmed':
        setSelected(null)
        break
      case 'removed':
      case 'hidden':
        setSelected((prev) => (prev === ev.id ? null : prev))
        setRemovedHere((prev) => (prev.includes(ev.id) ? prev : [...prev, ev.id]))
        if (getArrangeSession()?.picks.some((p) => p.id === ev.id)) setPickOut(ev.id, true)
        break
      case 'restored':
        setRemovedHere((prev) => prev.filter((k) => k !== ev.id))
        if (getArrangeSession()?.picks.some((p) => p.id === ev.id)) setPickOut(ev.id, false)
        break
    }
    if (['moved', 'rotated', 'hidden', 'removed', 'restored', 'placed'].includes(ev.type)) setDirty(true)
  }, [])

  // ---- Replace a piece

  const findReplacements = async (node: number) => {
    if (!token || !start) return
    const piece = start.room_furniture.find((p) => p.node === node)
    const kind = rowsRef.current[node]?.kind ?? (piece?.same_kind_available === false ? start.categories[0] ?? '' : '')
    const old = rowsRef.current[node]?.chosen
    setRows((prev) => ({ ...prev, [node]: { kind, phase: 'finding', candidates: [] } }))
    if (old) viewer.current?.unswapItem(`${old.sku}#${node}`)
    try {
      const d = await makeSuggestions(token, { task_id: start.task_id, kind: 'replace', node, ...(kind ? { category: kind } : {}) }, () => alive.current)
      const list = candidatesOf(d.result)
      setRows((prev) => ({
        ...prev,
        [node]: { kind, phase: 'done', candidates: list, message: list.length ? undefined : d.result?.message || 'No better match in the shop for this piece yet.' },
      }))
    } catch (e: any) {
      // Nothing of this kind in the shop: offer another kind, as the app does.
      if (e.code === 'NO_SAME_KIND_IN_SHOP') setStart((s) => s && { ...s, room_furniture: s.room_furniture.map((p) => (p.node === node ? { ...p, same_kind_available: false } : p)) })
      const next = e.code === 'NO_SAME_KIND_IN_SHOP' && !kind ? start.categories[0] ?? '' : kind
      setRows((prev) => ({ ...prev, [node]: { kind: next, phase: 'error', candidates: [], message: e.message } }))
    }
  }

  const choose = (node: number, c: Candidate) => {
    const row = rows[node]
    if (!row) return
    if (row.chosen) viewer.current?.unswapItem(`${row.chosen.sku}#${node}`)
    if (row.chosen?.sku === c.sku) {
      setRows((prev) => ({ ...prev, [node]: { ...row, chosen: undefined, swapOk: undefined } }))
      return
    }
    setRows((prev) => ({ ...prev, [node]: { ...row, chosen: c, swapOk: null } }))
    viewer.current?.swapRoomNode({ id: `${c.sku}#${node}`, url: c.model_3d_url, node })
  }

  const clearRow = (node: number) => {
    const row = rows[node]
    if (row?.chosen) viewer.current?.unswapItem(`${row.chosen.sku}#${node}`)
    setRows((prev) => {
      const next = { ...prev }
      delete next[node]
      return next
    })
  }

  const choices = Object.entries(rows).filter(([, r]) => r.chosen) as Array<[string, Row & { chosen: Candidate }]>
  const allSwapped = choices.length > 0 && choices.every(([, r]) => r.swapOk === true)

  const saveReplace = async () => {
    if (!token || !start || !allSwapped) return
    setSaving(true)
    try {
      let exp: ViewerSceneExport
      try {
        exp = await viewer.current!.exportScene()
      } catch {
        toast.error('The 3D scene could not be read. Please try again.')
        return
      }
      const extra: Record<string, Candidate> = Object.fromEntries(choices.map(([node, r]) => [`${r.chosen.sku}#${node}`, r.chosen]))
      // The app's sceneJsonFromExport with no base design: every piece is new (source: manual).
      const scene = {
        hiddenRoomNodes: exp.hiddenRoomNodes,
        furnitureUrls: exp.items.map((it) => {
          const c = extra[it.id]
          return {
            source: 'manual',
            name: c?.name,
            price: c?.price ?? null,
            originalPrice: c?.original_price ?? null,
            image: c?.image_url ?? null,
            id: skuOf(it.id),
            url: it.url,
            position: it.position,
            rotation: it.rotation,
            scale: [1, 1, 1],
            ...(it.replaces ? { replaces: { sku: skuOf(it.replaces) } } : {}),
          }
        }),
      }
      const names = choices.map(([node]) => {
        const p = start.room_furniture.find((x) => x.node === Number(node))
        return p ? pieceLabel(p.category || p.name) : 'Piece'
      })
      const d = await json(await fetch('/api/designs/create', authed(token, { method: 'POST', body: JSON.stringify({ task_id: start.task_id, kind: 'manual', name: `Replace: ${names.join(', ')}`, scene }) })))
      toast.success('Design saved — the app shows it too.')
      router.push(`/designs/${d.design_id}`)
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSaving(false)
    }
  }

  // ---- Add a piece

  const findAddPieces = async () => {
    if (!token || !start) return
    setFinding(true)
    cancelPlacing()
    setAddDesign(null) // the earlier suggestions belong to the earlier design
    try {
      const d = await makeSuggestions(token, { task_id: start.task_id, kind: 'add', categories: kinds }, () => alive.current)
      setAddDesign(d)
      if (!candidatesOf(d.result).length) toast.error(d.result?.message || 'No pieces found for these kinds yet.')
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setFinding(false)
    }
  }

  const place = (c: Candidate) => {
    const prev = placingRef.current
    if (prev) viewer.current?.removeItem(prev.id)
    if (prev?.c.sku === c.sku) {
      setPlacing(null)
      return
    }
    const id = `${c.sku}#900`
    setPlacing({ id, c, shown: false })
    viewer.current?.setEditMode(true)
    // Retried until the viewer takes it (it may still be settling), as the app does.
    let tries = 0
    const tryPlace = () => {
      if (placingRef.current?.id !== id || placingRef.current.shown || tries++ >= 10) return
      viewer.current?.placeItem({ id, url: c.model_3d_url, klass: 'floor' })
      setTimeout(tryPlace, 1500)
    }
    setTimeout(tryPlace, 0)
  }

  const cancelPlacing = () => {
    const p = placingRef.current
    if (!p) return
    viewer.current?.removeItem(p.id)
    viewer.current?.setEditMode(false)
    setPlacing(null)
  }

  const saveAdd = async () => {
    if (!token || !addDesign || !placing) return
    setSaving(true)
    try {
      viewer.current?.selectItem(null)
      let exp: ViewerSceneExport
      try {
        exp = await viewer.current!.exportScene()
      } catch {
        toast.error('The 3D scene could not be read. Please try again.')
        return
      }
      const it = exp.items.find((x) => x.id === placing.id)
      if (!it) {
        toast.error('Place the piece in the room first.')
        return
      }
      const body = { sku: placing.c.sku, base_version: addDesign.version, position: it.position, rotation: [0, 0, it.rotation?.[2] ?? 0] }
      await json(await fetch(`/api/designs/${addDesign.design_id}/selection`, authed(token, { method: 'PUT', body: JSON.stringify(body) })))
      toast.success('Design saved — the app shows it too.')
      router.push(`/designs/${addDesign.design_id}`)
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSaving(false)
    }
  }

  // ---- Design myself

  const placeFromCatalog = (c: CatalogItem) => {
    const viewerId = `${c.sku}#w${++addSeq.current}`
    setAdded((prev) => ({ ...prev, [viewerId]: c }))
    viewer.current?.setEditMode(true)
    viewer.current?.placeItem({ id: viewerId, url: c.model_3d_url, klass: 'floor' })
    setPicker(false)
  }

  const saveArrangement = async () => {
    if (!token || !start) return
    setSaving(true)
    try {
      viewer.current?.selectItem(null)
      let exp: ViewerSceneExport
      try {
        exp = await viewer.current!.exportScene()
      } catch {
        toast.error('The 3D scene could not be read. Please try again.')
        return
      }
      // The app's sceneJsonFromExport with no base design: every piece is new (source: manual).
      const scene = {
        hiddenRoomNodes: exp.hiddenRoomNodes,
        furnitureUrls: exp.items.map((it) => {
          const c = added[it.id]
          return { source: 'manual', name: c?.name, price: c?.price ?? null, originalPrice: c?.original_price ?? null, image: c?.image_url ?? null, id: skuOf(it.id), url: it.url, position: it.position, rotation: it.rotation, scale: [1, 1, 1] }
        }),
      }
      if (scene.furnitureUrls.length === 0 && scene.hiddenRoomNodes.length === 0) {
        toast.error('Nothing to save yet: add a piece or change the room first.')
        return
      }
      if (isGuest) {
        // The app's guest save gate: keep it, ask to sign in, save it on the account's sample room after.
        keepPendingGuestDesign({ roomType: start.room.room_type, name: 'My design', scene })
        toast.info('Sign in to keep this design. It is saved to your account right after.')
        router.push('/login?next=/designs')
        return
      }
      const d = await json(await fetch('/api/designs/create', authed(token, { method: 'POST', body: JSON.stringify({ task_id: start.task_id, kind: 'manual', scene }) })))
      if (arrangingHere) endArrangeSession()
      toast.success('Design saved — the app shows it too.')
      router.push(`/designs/${d.design_id}`)
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSaving(false)
    }
  }

  // ---- Page

  if (loading) return <p className="text-sm">Loading…</p>
  if (!customer && !isGuest) return <p className="text-sm"><Link href={`/login?next=${encodeURIComponent(`/designs/new?room=${roomId}&mode=${mode}`)}`} className="underline">Sign in</Link> to design this room.</p>
  if (error) return <p className="text-sm text-red-600">{error}</p>
  if (!start) return <div className="w-full aspect-[16/10] bg-[#F5F4F0] animate-pulse" />

  const { room } = start
  const roomName = room.name || roomTypeLabel(room.room_type)
  const info = DESIGN_MODES.find((m) => m.key === mode)!
  const roomHref = `/designs?type=${encodeURIComponent(room.room_type)}&room=${room.room_id}&mode=${mode}`
  const crumbs = (
    <p className="text-xs text-[#8E8E8E] mb-4">
      <Link href="/designs" className="hover:text-[#10182B]">My Designs</Link>
      {' / '}<Link href={`/designs?type=${encodeURIComponent(room.room_type)}`} className="hover:text-[#10182B]">{roomTypeLabel(room.room_type)}</Link>
      {' / '}<Link href={roomHref} className="hover:text-[#10182B]">{roomName}</Link>
      {' / '}<span className="text-[#10182B]">New {info.label} design</span>
    </p>
  )
  if (!room.designs_supported) return <>{crumbs}<p className="text-sm">Designs for {roomTypeLabel(room.room_type).toLowerCase()} rooms are coming soon.</p></>
  if (!sceneData) return <>{crumbs}<p className="text-sm">This room&apos;s 3D model isn&apos;t ready yet. Try again in a few minutes.</p></>
  if (mode === 'replace' && start.room_furniture.length === 0) {
    return <>{crumbs}<p className="text-sm">No pieces of furniture were found in this room to replace.</p></>
  }

  const activePiece = start.room_furniture.find((p) => p.node === active) ?? null
  const activeRow = active != null ? rows[active] : undefined
  const addGroups = addDesign?.result?.categories?.length
    ? addDesign.result.categories
    : addDesign
      ? [{ category: addDesign.result?.category ?? 'Suggestions', auto_filled: false, candidates: candidatesOf(addDesign.result) }]
      : []

  return (
    <>
      {crumbs}
      <h1 className="text-3xl mb-1" style={{ fontFamily: "'Henry Trial', serif" }}>{info.label}</h1>
      <p className="text-sm text-[#4B4B4B] mb-6">{roomName} · {info.tip.replace(/^[^:]+:\s*/, '')}</p>

      <div className="grid lg:grid-cols-12 gap-8 items-start">
        {/* The 3D view stays in sight while the list on the right scrolls. */}
        <div className="lg:col-span-8 lg:sticky lg:top-28">
          <div className="relative">
            <AppViewer ref={viewer} sceneData={sceneData} sceneKey={`${roomId}:${mode}`} onEvent={onEvent} />
            {ready && (
              <>
                <div className="absolute top-16 right-5 flex gap-2">
                  <button className={chip(cut.ceiling)} onClick={() => setCut((c) => ({ ...c, ceiling: !c.ceiling }))}>{cut.ceiling ? 'Ceiling off' : 'Ceiling'}</button>
                  <button className={chip(cut.walls)} onClick={() => setCut((c) => ({ ...c, walls: !c.walls }))}>{cut.walls ? 'Walls off' : 'Walls'}</button>
                </div>
                {mode === 'manual' && selected && (
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 flex flex-col gap-2">
                    {ROTATIONS.map(([deg, label]) => (
                      <Tip key={deg} text={`${label}: turn the selected piece.`}>
                        <button className={`${chip()} flex items-center gap-1`} onClick={() => viewer.current?.rotateItem(deg)} aria-label={label}>
                          {deg < 0 ? <RotateCcw size={12} /> : <RotateCw size={12} />} {Math.abs(deg)}°
                        </button>
                      </Tip>
                    ))}
                    <Tip text="Delete: take the selected piece out of this design.">
                      <button className={`${chip()} flex items-center justify-center`} onClick={() => viewer.current?.removeItem(selected)} aria-label="Delete this piece"><Trash2 size={14} className="text-red-600" /></button>
                    </Tip>
                  </div>
                )}
                {mode === 'manual' && dirty && (
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-3 bg-white/95 shadow px-4 py-2 rounded-full text-xs items-center whitespace-nowrap">
                    <Tip text="Undo: take back your last change."><button className="underline" onClick={() => viewer.current?.undoArrange()}>Undo</button></Tip>
                    <span className="text-[#8E8E8E]">Unsaved</span>
                    <button disabled={saving} className="bg-[#D1903E] text-white px-3 py-1 rounded-full disabled:opacity-60" onClick={saveArrangement}>{saving ? 'Saving…' : 'Save Design'}</button>
                  </div>
                )}
                {mode === 'add' && placing?.shown && (
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 flex flex-col gap-2">
                    {ROTATIONS.map(([deg, label]) => (
                      <Tip key={deg} text={`${label}: turn the piece.`}>
                        <button className={`${chip()} flex items-center gap-1`} onClick={() => viewer.current?.rotateItem(deg)} aria-label={label}>
                          {deg < 0 ? <RotateCcw size={12} /> : <RotateCw size={12} />} {Math.abs(deg)}°
                        </button>
                      </Tip>
                    ))}
                  </div>
                )}
                {mode === 'replace' && choices.length > 0 && (
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-3 bg-white/95 shadow px-4 py-2 rounded-full text-xs items-center whitespace-nowrap">
                    <span className="text-[#8E8E8E]">{choices.length} piece{choices.length === 1 ? '' : 's'} replaced{!allSwapped ? ' · loading…' : ''}</span>
                    <button disabled={saving || !allSwapped} className="bg-[#D1903E] text-white px-3 py-1 rounded-full disabled:opacity-60" onClick={saveReplace}>{saving ? 'Saving…' : 'Save Design'}</button>
                  </div>
                )}
                {mode === 'add' && placing?.shown && (
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-3 bg-white/95 shadow px-4 py-2 rounded-full text-xs items-center whitespace-nowrap">
                    <span className="text-[#8E8E8E] max-w-[14rem] truncate">{placing.c.name}</span>
                    <button className="underline" onClick={cancelPlacing}>Cancel</button>
                    <button disabled={saving} className="bg-[#D1903E] text-white px-3 py-1 rounded-full disabled:opacity-60" onClick={saveAdd}>{saving ? 'Saving…' : 'Save Design'}</button>
                  </div>
                )}
              </>
            )}
          </div>
          <p className="text-[11px] text-[#8E8E8E] mt-2">
            {mode === 'replace'
              ? 'Click a boxed piece (or pick it on the right), find replacements, then click one to see it in your room.'
              : mode === 'add'
                ? 'Pick kinds of furniture, find pieces, then click one: drag it where you want it and turn it with the buttons on the left.'
                : mode === 'manual'
                  ? 'Click a piece to select it, drag it to move it, turn or delete it with the buttons on the left. Add pieces from the shop on the right, then Save Design.'
                  : mode === 'whole'
                    ? 'Your room as scanned. Choose a style on the right; the AI furnishes the whole room and makes its photos.'
                    : 'Your room as scanned. Pick a template on the right; its pieces are placed in this room for you.'}
          </p>
        </div>

        <aside className="lg:col-span-4">
          {mode === 'whole' ? (
            <WholeRoomPanel
              roomType={room.room_type}
              taskId={start.task_id}
              token={token!}
              customStyleAvailable={!!start.custom_style_available}
              hasRoomPieces={(start.room_pieces ?? start.room_furniture).length > 0}
              runInProgress={!!start.run_in_progress}
              guest={isGuest}
              onSignIn={(form) => {
                keepPendingGuestWholeRoom({ roomType: room.room_type, ...form })
                router.push(`/login?next=${encodeURIComponent(`/designs?type=${room.room_type}`)}`)
              }}
              onStarted={(id) => router.push(`/designs/${id}`)}
            />
          ) : mode === 'manual' ? (
            <>
              <div className="grid grid-cols-2 gap-2 mb-4">
                <Tip text="Add furniture: pick a piece with a 3D model and place it in this room."><Button variant="outline" onClick={() => setPicker(true)} className="w-full"><Plus size={16} className="mr-1" /> Add furniture</Button></Tip>
                <Tip text="Choose from the shop: browse the shop, pick pieces (several at once), and come back to see them in this room.">
                  <Button variant="outline" className="w-full" onClick={() => { startArrangeSession(room.room_id, roomName, myHref); router.push('/shop') }}>
                    {arrangingHere ? `Shop again (${inRoom(arrange!).length})` : 'Choose from the shop'}
                  </Button>
                </Tip>
              </div>
              <h2 className="text-lg mb-3" style={{ fontFamily: "'Henry Trial', serif" }}>From the shop</h2>
              {Object.keys(added).filter((id) => !removedHere.includes(id)).length === 0 ? (
                <p className="text-sm text-[#8E8E8E]">No shop pieces yet. Add furniture, or move and take out the room&apos;s own pieces, then Save Design.</p>
              ) : (
                <ul className="divide-y divide-[#e8e4dc]">
                  {Object.entries(added).filter(([id]) => !removedHere.includes(id)).map(([id, c]) => (
                    <li key={id} className={`py-3 flex gap-3 items-center ${selected === id ? 'bg-[#FCF9F2] -mx-2 px-2' : ''}`}>
                      <button className="w-14 h-14 bg-[#F5F4F0] shrink-0 overflow-hidden" onClick={() => viewer.current?.selectItem(id)} title="Select in the 3D view">
                        {c.image_url && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={c.image_url} alt="" className="w-full h-full object-cover" />
                        )}
                      </button>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm truncate">{c.name}</p>
                        <p className="text-xs text-[#4B4B4B]">{c.price != null ? formatPrice(c.price) : ''}</p>
                      </div>
                      <button onClick={() => viewer.current?.removeItem(id)} className="text-[#8E8E8E] hover:text-red-600 flex items-center gap-1 text-xs"><Trash2 size={12} /> Remove</button>
                    </li>
                  ))}
                </ul>
              )}
              {removedHere.filter((k) => k.startsWith('node:')).length > 0 && (
                <div className="mt-6">
                  <h3 className="text-sm mb-2">Taken out of the real room</h3>
                  <ul className="divide-y divide-[#e8e4dc]">
                    {removedHere.filter((k) => k.startsWith('node:')).map((key) => {
                      const rp = (start.room_pieces ?? start.room_furniture).find((p) => `node:${p.node}` === key)
                      return (
                        <li key={key} className="py-2 flex items-center gap-3 text-sm">
                          <span className="flex-1 truncate">{rp ? pieceLabel(rp.name || rp.category) : key}</span>
                          <button className="underline text-xs" onClick={() => viewer.current?.restoreDeleted(key)}>Restore</button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}
              <Button className="w-full mt-6" onClick={saveArrangement} disabled={saving || !dirty}>{saving ? 'Saving…' : 'Save Design'}</Button>
              {picker && <CatalogPicker token={token!} roomType={room.room_type} onPick={placeFromCatalog} onClose={() => setPicker(false)} />}
            </>
          ) : mode === 'swap' ? (
            <SwapTemplatesPanel
              roomType={room.room_type}
              taskId={start.task_id}
              token={token!}
              used={start.templates_used ?? []}
              runInProgress={!!start.run_in_progress}
              onStarted={(id) => router.push(`/designs/${id}`)}
            />
          ) : mode === 'replace' ? (
            <>
              <h2 className="text-lg mb-3" style={{ fontFamily: "'Henry Trial', serif" }}>Pieces of your room</h2>
              <ul className="divide-y divide-[#e8e4dc] mb-6">
                {start.room_furniture.map((p) => {
                  const r = rows[p.node]
                  return (
                    <li key={p.node}>
                      <button onClick={() => setActive(p.node)} className={`w-full py-2 flex items-center gap-3 text-left ${active === p.node ? 'bg-[#FCF9F2] -mx-2 px-2' : ''}`}>
                        <div className="w-10 h-10 bg-[#F5F4F0] shrink-0">
                          {p.image_url && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={p.image_url} alt="" className="w-full h-full object-cover" />
                          )}
                        </div>
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm truncate">{pieceLabel(p.category || p.name)}</span>
                          {r?.chosen && <span className="block text-[11px] text-[#D1903E] truncate">→ {r.chosen.name}{r.swapOk === false ? ' (does not fit)' : ''}</span>}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
              {activePiece && (
                <div className="border-t border-[#e8e4dc] pt-4">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-sm">Replace the {pieceLabel(activePiece.category || activePiece.name).toLowerCase()}</h3>
                    {activeRow && <button className="text-xs underline text-[#8E8E8E]" onClick={() => clearRow(activePiece.node)}>Keep mine</button>}
                  </div>
                  <div className="flex gap-2 mb-3">
                    <select
                      value={activeRow?.kind ?? (activePiece.same_kind_available === false ? start.categories[0] ?? '' : '')}
                      onChange={(e) => setRows((prev) => ({ ...prev, [activePiece.node]: { ...(prev[activePiece.node] ?? { phase: 'idle', candidates: [] }), kind: e.target.value } }))}
                      className="flex-1 border border-[#e1e1e1] px-2 py-1.5 text-sm bg-white"
                    >
                      {activePiece.same_kind_available !== false && <option value="">Same kind</option>}
                      {start.categories.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <Button
                      variant="outline"
                      disabled={activeRow?.phase === 'finding'}
                      onClick={() => findReplacements(activePiece.node)}
                    >
                      {activeRow?.phase === 'finding' ? 'Finding…' : activeRow?.phase === 'done' ? 'Find again' : 'Find replacements'}
                    </Button>
                  </div>
                  {activeRow?.phase === 'finding' && <p className="text-xs text-[#8E8E8E]">Looking through the shop… this can take a minute.</p>}
                  {activeRow?.message && <p className={`text-xs ${activeRow.phase === 'error' ? 'text-red-600' : 'text-[#4B4B4B]'}`}>{activeRow.message}</p>}
                  {activeRow && activeRow.candidates.length > 0 && (
                    <div className="grid grid-cols-3 gap-2">
                      {activeRow.candidates.map((c) => (
                        <CandidateCard
                          key={c.sku}
                          c={c}
                          on={activeRow.chosen?.sku === c.sku}
                          badge={c.close_match ? 'Close match' : undefined}
                          note={activeRow.chosen?.sku === c.sku ? (activeRow.swapOk === null ? 'Loading…' : activeRow.swapOk ? 'In your room' : 'Does not fit') : undefined}
                          onClick={() => choose(activePiece.node, c)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
              {!activePiece && <p className="text-sm text-[#8E8E8E]">Pick a piece to replace.</p>}
            </>
          ) : (
            <>
              <h2 className="text-lg mb-1" style={{ fontFamily: "'Henry Trial', serif" }}>What to add</h2>
              <p className="text-xs text-[#8E8E8E] mb-3">Pick up to 3 kinds, or none and we pick for you.</p>
              <div className="flex flex-wrap gap-2 mb-4">
                {start.categories.map((c) => {
                  const on = kinds.includes(c)
                  return (
                    <button
                      key={c}
                      onClick={() => setKinds((k) => (on ? k.filter((x) => x !== c) : k.length < 3 ? [...k, c] : k))}
                      className={`px-3 py-1.5 text-xs border ${on ? 'bg-[#10182B] text-white border-[#10182B]' : 'border-[#e1e1e1] hover:border-[#10182B]'}`}
                    >
                      {c}
                    </button>
                  )
                })}
              </div>
              <Button onClick={findAddPieces} disabled={finding}>{finding ? 'Finding…' : addDesign ? 'Find again' : 'Find pieces'}</Button>
              {finding && <p className="text-xs text-[#8E8E8E] mt-2">Looking through the shop… this can take a minute.</p>}
              {addGroups.map((g) => (
                <div key={g.category} className="mt-5">
                  <h3 className="text-sm mb-2">
                    {g.category}
                    {g.auto_filled && <span className="ml-2 text-[10px] uppercase tracking-wider px-1.5 py-0.5 bg-[#E5C68C]">Picked for you</span>}
                  </h3>
                  {g.candidates.length === 0 ? (
                    <p className="text-xs text-[#8E8E8E]">Nothing of this kind fits your room yet.</p>
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      {g.candidates.map((c) => (
                        <CandidateCard key={c.sku} c={c} on={placing?.c.sku === c.sku} note={placing?.c.sku === c.sku ? (placing.shown ? 'Drag it into place' : 'Loading…') : undefined} onClick={() => place(c)} />
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </>
          )}
        </aside>
      </div>
    </>
  )
}

export default function NewDesignPage() {
  return (
    <Shell wide>
      <Suspense fallback={<p className="text-sm">Loading…</p>}>
        <NewDesign />
      </Suspense>
    </Shell>
  )
}
