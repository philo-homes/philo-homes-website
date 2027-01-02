'use client'
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { useParams, useRouter } from 'next/navigation'
import { Plus, RotateCcw, RotateCw, Trash2 } from 'lucide-react'
import { toast } from '@/components/Toast'
import Tip, { TipHint } from '@/components/Tip'
import Shell from '@/components/Shell'
import { Button } from '@/components/Section'
import { useAuth } from '@/context/AuthContext'
import { useCart } from '@/context/CartContext'
import type { CatalogItem, CoinTerms, FurnitureItem, RoomFurniturePiece, SceneJson } from '@/lib/designs'
import { lookupFurniture, ShopItem, storeFetch } from '@/lib/medusa'
import DesignShopSheet from '@/components/DesignShopSheet'
import { formatPrice } from '@/lib/format'
import { needsBalance, parseCoinTerms, priceLabel, renderPrompt } from '@/lib/renderPrice'
import { modeLabel, roomTypeLabel } from '@/lib/designModes'
import { runCaption, runProgress, type RunProgressInfo } from '@/lib/runProgress'
import { swapTemplate, type SwapMissing } from '@/lib/swapTemplates'
import { keepPendingGuestDesign } from '@/lib/guest'
import { markSeen } from '@/lib/seen'
import { endArrangeSession, getArrangeSession, inRoom, setPickOut, startArrangeSession, useArrangeSession } from '@/lib/arrange'
import type { AppViewerHandle, ViewerEvent, ViewerSceneData, ViewerSceneExport } from '@/components/AppViewer'

// The app's viewer runs in an iframe; nothing of it renders on the server.
const AppViewer = dynamic(() => import('@/components/AppViewer'), { ssr: false, loading: () => <div className="w-full aspect-[16/10] bg-[#f5f5f5]" /> })

// GET /api/designs/:designId — a rooms-API design (the app's Rooms) with its scene.
type Payload = {
  design_id: string
  room_id: string
  status: string
  version: number
  render_running: boolean
  name: string | null
  design_type: string
  mode: string | null
  design_style: string | null
  error: string | null
  render_urls: string[]
  render_status: string | null
  render_version: number | null
  render_error: string | null
  /** Not a whole-room design (those render by themselves, for free). */
  can_render: boolean
  coins: CoinTerms | null
  scene: SceneJson | null
  room_furniture: RoomFurniturePiece[]
  /** The room's own pieces could not be loaded (so room_furniture is empty). */
  room_furniture_failed: boolean
  room: { room_id: string; name: string | null; room_type: string; room_length: number | null; room_width: number | null } | null
  // A run in progress (the app's progress bar), and a Swap's template and outcome.
  created_at: string
  stage: string | null
  progress: RunProgressInfo | null
  template_id: string | null
  left_out: { missing: SwapMissing[]; notShown: string[] }
}

const titleCase = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
// The app's roomTypeLabel, which it also uses for the room's own pieces ("Bed0_World" -> "Bed0 World").
const pieceLabel = (s: string) => {
  const words = s.replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
const TYPE_LABEL: Record<string, string> = { whole_room: 'Whole room', single_item: 'One piece', manual: 'Arranged by you' }
// The app's left-hand tools (RoomDesignParts ROTATIONS).
const ROTATIONS = [
  [-90, 'Turn left 90°'],
  [-15, 'Turn left 15°'],
  [15, 'Turn right 15°'],
  [90, 'Turn right 90°'],
] as const
// Viewer ids are '<sku>', '<sku>#2' (a second copy) or '<sku>#w3' (added here).
const skuOf = (viewerId: string) => viewerId.replace(/#.*$/, '')
const chip = (on = false) => `shadow px-3 py-1.5 text-xs rounded-full ${on ? 'bg-[#10182B] text-white' : 'bg-white/95 text-[#1F1F1F]'}`

/**
 * scene.json in the viewer, as the app's loadDesignScene builds it: unique
 * viewer ids for repeated skus, itemIndex mapping them back, positions in
 * metres (pipeline frame, Z-up).
 */
function viewerScene(scene: SceneJson) {
  const seen: Record<string, number> = {}
  const itemIndex: Record<string, number> = {}
  const items: Array<FurnitureItem & { viewerId: string }> = []
  ;(scene.furnitureUrls ?? []).forEach((f, i) => {
    if (!Array.isArray(f.position) || f.position.length !== 3) return
    seen[f.id] = (seen[f.id] ?? 0) + 1
    const viewerId = seen[f.id] === 1 ? f.id : `${f.id}#${seen[f.id]}`
    itemIndex[viewerId] = i
    items.push({ ...f, viewerId })
  })
  const sceneData: ViewerSceneData = {
    environment: 'studio',
    frame: 'pipeline',
    items: [
      {
        id: 'room',
        name: 'room.glb',
        url: scene.roomUrl as string,
        lit: true,
        zUp: true,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        hiddenNodes: (scene.hiddenRoomNodes ?? []).filter((n) => Number.isInteger(n) && n >= 0),
      },
      ...items.map((f) => ({
        id: f.viewerId,
        name: `${f.id}.glb`,
        url: f.url,
        position: f.position.map((n) => n / 100),
        rotation: Array.isArray(f.rotation) ? f.rotation : [0, 0, 0],
        scale: Array.isArray(f.scale) ? f.scale : [1, 1, 1],
      })),
    ],
  }
  return { sceneData, items, itemIndex }
}

/** The app's sceneJsonFromExport: metadata carried over for pieces already there; new ones are source: manual. */
function sceneFromExport(exp: ViewerSceneExport, base: SceneJson, itemIndex: Record<string, number>, added: Record<string, CatalogItem>) {
  return {
    hiddenRoomNodes: exp.hiddenRoomNodes,
    furnitureUrls: exp.items.map((it) => {
      const idx = itemIndex[it.id]
      const was = idx != null ? base.furnitureUrls[idx] : undefined
      const c = added[it.id]
      return {
        ...(was ?? { source: 'manual', name: c?.name, price: c?.price ?? null, originalPrice: c?.original_price ?? null, image: c?.image_url ?? null }),
        id: skuOf(it.id),
        url: it.url,
        position: it.position,
        rotation: it.rotation,
        // Catalog GLBs are true size; the backend takes only [1, 1, 1].
        scale: [1, 1, 1],
        ...(it.replaces ? { replaces: { sku: skuOf(it.replaces) } } : {}),
      }
    }),
  }
}

export default function DesignDetailPage() {
  const { designId } = useParams<{ designId: string }>()
  const router = useRouter()
  const { customer, token, loading, isGuest, guestUserId } = useAuth()
  const { add, busy } = useCart()
  const viewer = useRef<AppViewerHandle>(null)
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState('')
  const [load, setLoad] = useState(0) // bump to reload the design (Discard, after a save)
  // Each catalog sku's shop piece (null: not in the shop), from /store/furniture.
  const [shop, setShop] = useState<Record<string, ShopItem | null>>({})
  const [shopOpen, setShopOpen] = useState(false)
  const [name, setName] = useState('')
  const [renaming, setRenaming] = useState(false)
  // The 3D view, as in the app's design view (useRoomDesigns viewEdit).
  const [ready, setReady] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [removed, setRemoved] = useState<string[]>([]) // viewer ids of shop pieces deleted
  const [deletedRoom, setDeletedRoom] = useState<string[]>([]) // 'node:N' of the room's own pieces deleted
  const [added, setAdded] = useState<Record<string, CatalogItem>>({})
  const [dirty, setDirty] = useState(false)
  const dirtyRef = useRef(false)
  dirtyRef.current = dirty
  const [canUndo, setCanUndo] = useState(false)
  const [cut, setCut] = useState({ ceiling: true, walls: false })
  const [saving, setSaving] = useState(false)
  const [picker, setPicker] = useState(false)
  const [pickerQ, setPickerQ] = useState('')
  const [catalogItems, setCatalogItems] = useState<CatalogItem[] | null>(null)
  const addSeq = useRef(0)
  const [rendering, setRendering] = useState(false)
  // Picks made in the shop for this design (the app's arrange session).
  const arrange = useArrangeSession()
  const myHref = `/designs/${designId}`
  const arrangingHere = !!arrange && arrange.returnHref === myHref
  const placedPicks = useRef<Set<string>>(new Set())

  useEffect(() => {
    if (!token) return
    fetch(`/api/designs/${designId}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.message || 'Could not load this design.')
        return r.json()
      })
      .then((d: Payload) => {
        setData(d)
        setName(d.name ?? '')
        // Opened once finished (ready or failed): "New" goes away here and in the app.
        if (d.status === 'COMPLETE' || d.status === 'FAILED') markSeen('design', d.design_id, token, guestUserId)
      })
      .catch((e) => setError(e.message))
  }, [designId, token, guestUserId, load])

  // Render photos: poll while a render runs (the app polls every 10 s).
  const renderRunning = data?.render_status === 'RUNNING'
  useEffect(() => {
    if (!renderRunning || !token) return
    const t = setInterval(async () => {
      const r = await fetch(`/api/designs/${designId}?lite=1`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }).catch(() => null)
      if (!r?.ok) return
      const d = await r.json()
      if (d.render_status === 'RUNNING') return
      setData((prev) => (prev ? { ...prev, render_status: d.render_status, render_version: d.render_version, render_error: d.render_error, render_urls: d.render_urls ?? prev.render_urls } : prev))
      if (d.render_status === 'COMPLETE') toast.success('Your photos are ready.')
      else if (d.render_status === 'FAILED') toast.error('The photos could not be made. Any coins were given back.')
    }, 10000)
    return () => clearInterval(t)
  }, [renderRunning, token, designId])

  // A design being made (a Swap placing its pieces, a whole room designing):
  // poll every 10 s like the app; reload the page's data once it settles.
  const making = !!data && !data.scene?.roomUrl && (data.status === 'RUNNING' || data.status === 'PREPARING')
  const [tick, setTick] = useState(0)
  const shownFraction = useRef(0)
  useEffect(() => {
    if (!making || !token) return
    const t = setInterval(async () => {
      const r = await fetch(`/api/designs/${designId}?lite=1`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }).catch(() => null)
      if (!r?.ok) return
      const d = await r.json()
      if (d.status !== 'RUNNING' && d.status !== 'PREPARING') {
        setLoad((n) => n + 1)
        return
      }
      setData((prev) => (prev ? { ...prev, status: d.status, stage: d.stage ?? null, progress: d.progress ?? null } : prev))
      setTick((n) => n + 1)
    }, 10000)
    // The clock-based estimate moves between polls too.
    const c = setInterval(() => setTick((n) => n + 1), 2000)
    return () => {
      clearInterval(t)
      clearInterval(c)
    }
  }, [making, token, designId])

  const renderPhotos = async () => {
    if (!token || !data) return
    if (dirty) {
      toast.error('Save your changes first: the photos show the saved design.')
      return
    }
    // No terms (the price could not be loaded) still asks for the usual price, as the app does.
    const coins = parseCoinTerms(data.coins)
    const b = needsBalance(coins) ? await storeFetch<{ available?: number }>('/store/coins?limit=1').catch(() => null) : null
    const ask = renderPrompt(coins, typeof b?.available === 'number' ? b.available : null)
    if (ask.kind === 'refuse') {
      toast.error(ask.message)
      return
    }
    if (!window.confirm(ask.message)) return
    setRendering(true)
    try {
      const r = await fetch(`/api/designs/${designId}/render`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
      const body = await r.json().catch(() => ({}))
      if (!r.ok) {
        toast.error(body?.message || 'Could not start the render.')
        return
      }
      setData((prev) => (prev ? { ...prev, render_status: 'RUNNING', render_error: null } : prev))
      toast.success('Rendering your photos — this takes a few minutes.')
    } catch {
      toast.error('No answer from the website. Reload the page to see whether the render started.')
    } finally {
      setRendering(false)
    }
  }

  // By part, not by `data`: a rename or a finished render changes `data` but not the scene.
  const sceneJson = data?.scene
  const roomFurniture = data?.room_furniture
  const scene = useMemo(() => (sceneJson?.roomUrl ? viewerScene(sceneJson) : null), [sceneJson])
  const sceneKey = `${designId}:v${data?.version ?? 0}:${load}`

  // A fresh scene: nothing selected, deleted, added or changed in it yet.
  useEffect(() => {
    setReady(false)
    setSelected(null)
    setRemoved([])
    setDeletedRoom([])
    setAdded({})
    setDirty(false)
    setCanUndo(false)
    placedPicks.current = new Set()
  }, [sceneKey])

  // Back from the shop: every pick in the room with a model is placed (once per scene).
  useEffect(() => {
    if (!ready || !arrangingHere || !arrange) return
    for (const p of inRoom(arrange)) {
      if (!p.modelUrl || placedPicks.current.has(p.id)) continue
      placedPicks.current.add(p.id)
      setAdded((prev) => ({ ...prev, [p.id]: { sku: p.sku, name: p.name, category: p.category ?? '', price: p.price, original_price: p.originalPrice, image_url: p.image, model_3d_url: p.modelUrl! } }))
      viewer.current?.placeItem({ id: p.id, url: p.modelUrl, klass: 'floor' })
    }
  }, [ready, arrangingHere, arrange])

  const chooseFromShop = () => {
    startArrangeSession(data?.room?.room_id ?? designId, data?.room?.name || roomTypeLabel(data?.room?.room_type), myHref)
    router.push('/shop')
  }

  // Edit mode with the room's own pieces (not those the design took out) as
  // targets — sent again a little later, as the app does, in case the page
  // was still settling. Not once something changed: setArrangeTargets starts
  // arranging afresh (it forgets what was deleted, so Restore would not work).
  useEffect(() => {
    if (!ready || !roomFurniture) return
    const hidden = sceneJson?.hiddenRoomNodes ?? []
    const list = roomFurniture.filter((p) => !hidden.includes(p.node)).map((p) => ({ node: p.node }))
    const send = () => {
      viewer.current?.setEditMode(true)
      viewer.current?.setArrangeTargets(list)
    }
    send()
    const timers = [1500, 4000].map((ms) => setTimeout(() => !dirtyRef.current && send(), ms))
    return () => timers.forEach(clearTimeout)
  }, [ready, sceneJson, roomFurniture])

  useEffect(() => {
    if (ready) viewer.current?.setRoomCut(cut)
  }, [cut, ready])

  const onEvent = useCallback((e: ViewerEvent) => {
    const ev = e as any
    if (['moved', 'rotated', 'hidden', 'removed', 'restored', 'placed'].includes(ev.type)) setDirty(true)
    switch (ev.type) {
      case 'sceneReady':
        setReady(true)
        break
      case 'viewerReset':
        setReady(false)
        break
      case 'selected':
      case 'placed':
        setSelected(ev.id ?? null)
        break
      case 'confirmed':
        setSelected(null)
        break
      case 'arrangeState':
        setCanUndo(!!ev.canUndo)
        break
      case 'placeFailed':
        setAdded((prev) => {
          const next = { ...prev }
          delete next[ev.id]
          return next
        })
        toast.error('That piece could not be loaded.')
        break
      case 'removed':
      case 'hidden': {
        const id = ev.id as string
        setSelected((prev) => (prev === id ? null : prev))
        if (id.startsWith('node:')) setDeletedRoom((prev) => (prev.includes(id) ? prev : [...prev, id]))
        else setRemoved((prev) => (prev.includes(id) ? prev : [...prev, id]))
        if (getArrangeSession()?.picks.some((p) => p.id === id)) setPickOut(id, true)
        break
      }
      case 'restored': {
        const id = ev.id as string
        setDeletedRoom((prev) => prev.filter((k) => k !== id))
        setRemoved((prev) => prev.filter((k) => k !== id))
        if (getArrangeSession()?.picks.some((p) => p.id === id)) setPickOut(id, false)
        break
      }
    }
  }, [])

  // The shop pieces in the room now: the design's, minus deleted, plus added here.
  const pieces = useMemo(() => {
    const fromDesign = (scene?.items ?? []).map((f) => ({ viewerId: f.viewerId, sku: f.id, name: f.name, price: f.price ?? null, image: f.image ?? null }))
    const fromHere = Object.entries(added).map(([viewerId, c]) => ({ viewerId, sku: c.sku, name: c.name, price: c.price, image: c.image_url }))
    return [...fromDesign, ...fromHere].filter((p) => !removed.includes(p.viewerId))
  }, [scene, added, removed])

  // Match each piece (catalog sku) to its shop product, with today's price and
  // availability (the app's fetchFurnitureBySkus).
  const skuKey = Array.from(new Set(pieces.map((p) => p.sku))).sort().join(',')
  useEffect(() => {
    if (!skuKey) return
    let live = true
    lookupFurniture(skuKey.split(','))
      .then(({ items, missing }) => {
        if (live) setShop((prev) => ({ ...prev, ...items, ...Object.fromEntries(missing.map((sku) => [sku, null])) }))
      })
      .catch(() => {
        // the shop is unreachable: rows keep saying "Looking up…"; the sheet has its own retry
      })
    return () => {
      live = false
    }
  }, [skuKey])

  useEffect(() => {
    if (!picker || catalogItems || !token) return
    const q = data?.room?.room_type ? `?room_type=${encodeURIComponent(data.room.room_type)}` : ''
    fetch(`/api/catalog${q}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(body?.message)
        setCatalogItems(body.items ?? [])
      })
      .catch((e) => {
        // Not kept as an empty catalog: opening the picker again tries again.
        toast.error(e?.message || 'Could not load the catalog.')
        setPicker(false)
      })
  }, [picker, catalogItems, token, data?.room?.room_type])

  const placeFromCatalog = (c: CatalogItem) => {
    const viewerId = `${c.sku}#w${++addSeq.current}`
    setAdded((prev) => ({ ...prev, [viewerId]: c }))
    viewer.current?.placeItem({ id: viewerId, url: c.model_3d_url, klass: 'floor' })
    setPicker(false)
  }

  const save = async () => {
    if (!token || !data?.scene || !scene) return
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
      const body = { base_version: data.version, scene: sceneFromExport(exp, data.scene, scene.itemIndex, added) }
      if (isGuest) {
        // The app's guest save gate: keep the scene, ask to sign in, save it on the account's sample room after.
        keepPendingGuestDesign({ roomType: data.room?.room_type ?? 'living-room', name: data.name || 'My design', scene: body.scene })
        toast.info('Sign in to keep this design. It is saved to your account right after.')
        window.location.href = '/login?next=/designs'
        return
      }
      const r = await fetch(`/api/designs/${designId}/scene`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const res = await r.json().catch(() => ({}))
      if (!r.ok) {
        toast.error(res?.message || 'Could not save the design.')
        return
      }
      toast.success('Saved — the app shows this version too.')
      if (arrangingHere) endArrangeSession() // one sitting of arranging ends with the save, as in the app
      setLoad((n) => n + 1)
    } catch {
      toast.error('Could not save: no answer from the website. Your changes are still here; try again.')
    } finally {
      setSaving(false)
    }
  }
  // A design piece is the viewer's to remove only once it has been selected.
  const removePiece = (viewerId: string) => {
    viewer.current?.selectItem(viewerId)
    viewer.current?.removeItem(viewerId)
  }
  const discard = () => setLoad((n) => n + 1)

  const deleteDesign = async () => {
    if (!token || !window.confirm('Delete this design? This removes it from the app too and cannot be undone.')) return
    const r = await fetch(`/api/designs/${designId}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
    if (!r.ok) {
      toast.error('Could not delete this design.')
      return
    }
    toast.success('Design deleted')
    window.location.href = '/designs'
  }

  // Renamed in the rooms API, so the app shows the same name.
  const saveName = async () => {
    const next = name.trim()
    if (token && next && next !== (data?.name ?? '')) {
      const r = await fetch(`/api/designs/${designId}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: next }),
      })
      const body = await r.json().catch(() => ({}))
      if (!r.ok) {
        toast.error(body?.message || 'Could not save the name.')
        return
      }
      setData((d) => (d ? { ...d, name: body.name ?? next } : d))
      setName(body.name ?? next)
    } else {
      setName(data?.name ?? '')
    }
    setRenaming(false)
  }

  // The variant to buy: the one the backend matched to the sku, when it can be bought today.
  const cartLine = (sku: string) => (shop[sku]?.purchasable ? shop[sku]!.variant_id : undefined)
  const meta = { source: 'design', room_id: data?.room?.room_id, design_id: designId }
  const openShop = () => {
    if (pieces.length === 0) {
      toast.error('This design has no furniture to add.')
      return
    }
    setShopOpen(true)
  }

  if (loading) return <Shell><p className="text-sm">Loading…</p></Shell>
  if (!customer && !isGuest) return <Shell><p className="text-sm"><Link href={`/login?next=/designs/${designId}`} className="underline">Sign in</Link> to open this design.</p></Shell>
  if (error) return <Shell><p className="text-sm text-red-600">{error}</p></Shell>
  if (!data) return <Shell wide><div className="w-full aspect-[16/10] bg-[#F5F4F0] animate-pulse" /></Shell>
  const tpl = swapTemplate(data.template_id)
  const crumbsTo = data.room ? `/designs?type=${encodeURIComponent(data.room.room_type)}&room=${data.room.room_id}${data.mode ? `&mode=${data.mode}` : ''}` : '/designs'
  if (data.status === 'FAILED') {
    return (
      <Shell>
        <p className="text-sm">
          {tpl ? `${tpl.name} could not be put in this room this time.` : 'This design failed to generate.'}
          {data.error ? ` (${data.error})` : ''}
        </p>
        <div className="flex flex-wrap gap-4 mt-4 text-sm">
          {tpl && data.room && <Link href={`/designs/new?room=${data.room.room_id}&mode=swap`} className="underline">Try again</Link>}
          {!tpl && <span className="text-[#4B4B4B]">Try it again from the room in the app.</span>}
          <Link href={crumbsTo} className="underline">Back to the room</Link>
          <button onClick={deleteDesign} className="text-[#8E8E8E] hover:text-red-600 flex items-center gap-1"><Trash2 size={12} /> Delete this design</button>
        </div>
      </Shell>
    )
  }
  if (!scene) {
    if (making) {
      void tick
      const p = runProgress(data)
      // The bar never goes back within one visit.
      shownFraction.current = Math.max(shownFraction.current, p.fraction)
      const pct = Math.round(shownFraction.current * 100)
      return (
        <Shell>
          <p className="text-xs text-[#8E8E8E] mb-4"><Link href="/designs" className="hover:text-[#10182B]">My Designs</Link>{' / '}<Link href={crumbsTo} className="hover:text-[#10182B]">{data.room?.name || roomTypeLabel(data.room?.room_type)}</Link>{' / '}<span className="text-[#10182B]">{data.name || 'New design'}</span></p>
          <h1 className="text-3xl mb-2" style={{ fontFamily: "'Henry Trial', serif" }}>{data.name || (tpl ? `Swap: ${tpl.name}` : 'Your design')}</h1>
          <p className="text-sm text-[#4B4B4B] mb-6">{tpl ? `Putting ${tpl.name}'s pieces in your room.` : 'The AI is designing your room.'} You can leave this page; the design shows under My Designs and in the app when it is done.</p>
          <div className="max-w-xl">
            <div className="h-2 bg-[#F0EDE6] overflow-hidden"><div className="h-full bg-[#D1903E] transition-[width] duration-1000" style={{ width: `${Math.max(2, pct)}%` }} /></div>
            <p className="text-xs text-[#4B4B4B] mt-2">{pct}% · {runCaption(p)}</p>
          </div>
          {tpl && (
            <div className="mt-8 flex gap-4 items-start max-w-xl">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={tpl.image} alt="" className="w-40 aspect-[4/3] object-cover bg-[#F5F4F0]" />
              <div className="text-sm text-[#4B4B4B]">
                <p style={{ fontFamily: "'Henry Trial', serif" }} className="text-base text-[#10182B]">{tpl.name}</p>
                <p>{tpl.blurb}</p>
                <p className="text-xs text-[#8E8E8E] mt-2">Its pieces stand where yours do. To get photos of the finished design, open it in 3D and click Render photos.</p>
              </div>
            </div>
          )}
        </Shell>
      )
    }
    const label = data.status === 'COMPLETE' ? 'finishing up' : `still ${data.status.toLowerCase().replace(/_/g, ' ')}`
    return <Shell><p className="text-sm">This design is {label}. Check back in a few minutes.</p></Shell>
  }

  const { room } = data
  const roomLabel = room ? room.name || titleCase(room.room_type) : 'Room'
  const typeLabel = data.mode ? modeLabel(data.mode) : TYPE_LABEL[data.design_type] ?? data.design_type
  const dims = room?.room_length && room?.room_width ? `${(room.room_length / 100).toFixed(1)} × ${(room.room_width / 100).toFixed(1)} m` : null
  const images = data.render_urls ?? []
  const roomPiece = (key: string) => data.room_furniture.find((p) => `node:${p.node}` === key)

  return (
    <Shell wide>
      <p className="text-xs text-[#8E8E8E] mb-4">
        <Link href="/designs" className="hover:text-[#10182B]">My Designs</Link>
        {room && (
          <>
            {' / '}<Link href={`/designs?type=${encodeURIComponent(room.room_type)}`} className="hover:text-[#10182B]">{roomTypeLabel(room.room_type)}</Link>
            {' / '}<Link href={`/designs?type=${encodeURIComponent(room.room_type)}&room=${room.room_id}`} className="hover:text-[#10182B]">{roomLabel}</Link>
            {data.mode && <>{' / '}<Link href={`/designs?type=${encodeURIComponent(room.room_type)}&room=${room.room_id}&mode=${data.mode}`} className="hover:text-[#10182B]">{modeLabel(data.mode)}</Link></>}
          </>
        )}
        {' / '}<span className="text-[#10182B]">{data.name || typeLabel}</span>
      </p>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          {renaming ? (
            <div className="flex gap-2">
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className="border border-[#e1e1e1] px-3 py-1 text-xl" style={{ fontFamily: "'Henry Trial', serif" }} />
              <Button variant="outline" onClick={saveName}>Save</Button>
            </div>
          ) : (
            <h1 className="text-3xl cursor-text" style={{ fontFamily: "'Henry Trial', serif" }} onClick={() => setRenaming(true)} title="Click to rename">
              {data.name || `${roomLabel} · ${data.design_style ?? typeLabel}`}
            </h1>
          )}
          <p className="text-sm text-[#4B4B4B] mt-1">{[roomLabel, typeLabel, data.design_style, dims].filter(Boolean).join(' · ')} · {pieces.length} pieces</p>
        </div>
        <div className="flex gap-3">
          <Tip text="Add furniture: pick a piece from the shop and place it in this design."><Button variant="outline" onClick={() => setPicker(true)}><Plus size={16} className="mr-1" /> Add furniture</Button></Tip>
          <Tip text="Choose from the shop: browse the shop, pick pieces (several at once), and come back to see them in this room."><Button variant="outline" onClick={chooseFromShop}>{arrangingHere ? `Shop again (${inRoom(arrange!).length} picked)` : 'Choose from the shop'}</Button></Tip>
          <Tip text="Shop this design: every shop piece of this design, with today's prices, ready to add to your cart."><Button onClick={openShop} disabled={busy}>{pieces.length > 0 ? `Shop ${pieces.length} piece${pieces.length === 1 ? '' : 's'}` : 'Shop this design'}</Button></Tip>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-8">
        <div className="lg:col-span-8">
          <div className="relative">
            <AppViewer ref={viewer} sceneData={scene.sceneData} sceneKey={sceneKey} onEvent={onEvent} />
            {ready && (
              <>
                {/* Ceiling and walls off/on, top right (as in the app). */}
                <div className="absolute top-16 right-5 flex gap-2">
                  <Tip text="Ceiling: hide or show the ceiling, to look into the room from above."><button className={chip(cut.ceiling)} onClick={() => setCut((c) => ({ ...c, ceiling: !c.ceiling }))}>{cut.ceiling ? 'Ceiling off' : 'Ceiling'}</button></Tip>
                  <Tip text="Walls: hide or show the walls that block your view."><button className={chip(cut.walls)} onClick={() => setCut((c) => ({ ...c, walls: !c.walls }))}>{cut.walls ? 'Walls off' : 'Walls'}</button></Tip>
                </div>
                {/* The selected piece: turn it or delete it (tap it again to unselect). */}
                {selected && (
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 flex flex-col gap-2">
                    {ROTATIONS.map(([deg, label]) => (
                      <Tip key={deg} text={`${label}: turn the selected piece.`}>
                        <button className={`${chip()} flex items-center gap-1`} onClick={() => viewer.current?.rotateItem(deg)} aria-label={label}>
                          {deg < 0 ? <RotateCcw size={12} /> : <RotateCw size={12} />} {Math.abs(deg)}°
                        </button>
                      </Tip>
                    ))}
                    <Tip text="Delete: remove the selected piece from this design.">
                      <button className={`${chip()} flex items-center justify-center text-red-600!`} onClick={() => viewer.current?.removeItem(selected)} aria-label="Delete this piece">
                        <Trash2 size={14} className="text-red-600" />
                      </button>
                    </Tip>
                  </div>
                )}
                {dirty && (
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-3 bg-white/95 shadow px-4 py-2 rounded-full text-xs items-center whitespace-nowrap">
                    {canUndo && <Tip text="Undo: take back your last change."><button className="underline" onClick={() => viewer.current?.undoArrange()}>Undo</button></Tip>}
                    <span className="text-[#8E8E8E]">Unsaved changes</span>
                    <Tip text="Discard: drop the changes you have not saved."><button className="underline" onClick={discard}>Discard</button></Tip>
                    <Tip text="Save: keep your changes as the next version of this design."><button disabled={saving} className="bg-[#D1903E] text-white px-3 py-1 rounded-full disabled:opacity-60" onClick={save}>{saving ? 'Saving…' : 'Save changes'}</button></Tip>
                  </div>
                )}
              </>
            )}
          </div>
          <p className="text-[11px] text-[#8E8E8E] mt-2">Click a piece to select it, click it again to unselect. Drag a selected piece to move it. Saved changes show up in the app too, except where you moved the room&apos;s own furniture: that is not saved yet.</p>
          {data.room_furniture_failed && <p className="text-xs text-red-600 mt-1">The room&apos;s own furniture could not be loaded, so it can&apos;t be selected. Reload the page to try again.</p>}
          <TipHint className="mt-1 text-[11px]!" />
          {data.can_render && (
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Tip text="Render photos: realistic photos of this design as saved. AI whole-room designs get theirs automatically; a template's are made when you ask.">
                <Button variant="outline" onClick={renderPhotos} disabled={rendering || renderRunning}>
                  {renderRunning ? 'Rendering…' : data.render_status === 'COMPLETE' || images.length ? 'Render again' : 'Render photos'}
                </Button>
              </Tip>
              <span className="text-xs text-[#8E8E8E]">
                {renderRunning
                  ? 'Making your photos — this takes a few minutes. You can leave this page.'
                  : data.render_status === 'FAILED'
                    ? `The last render failed${data.render_error ? ` (${data.render_error})` : ''}. Any coins were given back.`
                    : priceLabel(parseCoinTerms(data.coins))}
                {!renderRunning && data.render_version != null && data.render_version < data.version && images.length > 0 && ' The photos show an earlier version.'}
              </span>
            </div>
          )}
          {images.length > 0 && (
            <div className="grid grid-cols-3 gap-3 mt-4">
              {images.slice(0, data.can_render ? 12 : 3).map((src, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <a key={i} href={src} target="_blank" rel="noreferrer"><img src={src} alt="" className="aspect-[4/3] w-full object-cover" /></a>
              ))}
            </div>
          )}
        </div>
        <aside className="lg:col-span-4">
          <h2 className="text-lg mb-3" style={{ fontFamily: "'Henry Trial', serif" }}>From the shop</h2>
          {pieces.length === 0 && <p className="text-sm text-[#8E8E8E]">No shop pieces in this design.</p>}
          <ul className="divide-y divide-[#e8e4dc]">
            {pieces.map((f) => {
              const p = shop[f.sku]
              const img = p?.thumbnail || f.image
              return (
                <li key={f.viewerId} className={`py-3 flex gap-3 ${selected === f.viewerId ? 'bg-[#FCF9F2] -mx-2 px-2' : ''}`}>
                  <button className="w-16 h-16 bg-[#F5F4F0] shrink-0" onClick={() => viewer.current?.selectItem(f.viewerId)} aria-label="Select in the 3D view" title="Select in the 3D view">
                    {img && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={img} alt="" className="w-full h-full object-cover" />
                    )}
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm truncate">
                      {p?.title ?? f.name ?? f.sku}
                      {added[f.viewerId] && <span className="ml-1 text-[10px] uppercase tracking-wider text-[#D1903E]">added here</span>}
                    </p>
                    <p className="text-xs text-[#4B4B4B]">
                      {p === undefined ? 'Looking up…' : p === null ? 'Not in the shop yet' : !p.purchasable ? 'Not available' : `${formatPrice(p.price?.amount)}${p.in_stock === false ? ' · Made to order' : ''}`}
                    </p>
                    <div className="flex gap-3 mt-1 text-xs">
                      {p && <Link href={`/shop/${p.handle}`} className="underline">View</Link>}
                      {p?.purchasable && <Tip text="Add to cart: put this piece in your cart."><button disabled={busy} onClick={() => { const v = cartLine(f.sku); if (v) add(v, 1, meta) }} className="underline">Add to cart</button></Tip>}
                      <Tip text="Remove: take this piece out of the design."><button onClick={() => removePiece(f.viewerId)} className="text-[#8E8E8E] hover:text-red-600 flex items-center gap-1"><Trash2 size={12} /> Remove</button></Tip>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
          {(data.left_out.missing.length > 0 || data.left_out.notShown.length > 0) && (
            <div className="mt-6 text-xs text-[#4B4B4B] bg-[#FCF9F2] p-4">
              {data.left_out.missing.length > 0 && (
                <>
                  <p className="mb-1">Not in this design:</p>
                  <ul className="list-disc ml-4 space-y-0.5">
                    {data.left_out.missing.map((m, i) => <li key={i}>{m.name} ({m.reason})</li>)}
                  </ul>
                </>
              )}
              {data.left_out.notShown.length > 0 && <p className={data.left_out.missing.length ? 'mt-2' : ''}>Not in the shop yet: {data.left_out.notShown.join(', ')}.</p>}
            </div>
          )}
          {deletedRoom.length > 0 && (
            <div className="mt-6">
              <h3 className="text-sm mb-2">Deleted from the real room</h3>
              <ul className="divide-y divide-[#e8e4dc]">
                {deletedRoom.map((key) => {
                  const rp = roomPiece(key)
                  return (
                    <li key={key} className="py-2 flex items-center gap-3 text-sm">
                      <div className="w-10 h-10 bg-[#F5F4F0] shrink-0">
                        {rp?.image_url && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={rp.image_url} alt="" className="w-full h-full object-cover" />
                        )}
                      </div>
                      <span className="flex-1 truncate">{rp ? pieceLabel(rp.name || rp.category) : key}</span>
                      <Tip text="Restore: put this piece of your room back where it really stood."><button className="underline text-xs" onClick={() => viewer.current?.restoreDeleted(key)}>Restore</button></Tip>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
          <Tip text="Delete this design: remove it for good, here and in the app." className="mt-6"><button onClick={deleteDesign} className="text-xs text-[#8E8E8E] hover:text-red-600 flex items-center gap-1"><Trash2 size={12} /> Delete this design</button></Tip>
        </aside>
      </div>

      {shopOpen && (
        <DesignShopSheet pieces={pieces.map((f) => ({ sku: f.sku, name: f.name, image: f.image }))} designId={designId} roomId={data.room?.room_id} onClose={() => setShopOpen(false)} />
      )}

      {picker && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setPicker(false)}>
          <div className="bg-white w-full max-w-3xl max-h-[80vh] overflow-auto p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg" style={{ fontFamily: "'Henry Trial', serif" }}>Add furniture to this room</h2>
              <button onClick={() => setPicker(false)} className="text-sm underline">Close</button>
            </div>
            <input value={pickerQ} onChange={(e) => setPickerQ(e.target.value)} placeholder="Search the catalog…" className="w-full border border-[#e1e1e1] px-3 py-2 text-sm mb-4" />
            {catalogItems === null ? (
              <p className="text-sm text-[#8E8E8E]">Loading…</p>
            ) : catalogItems.length === 0 ? (
              <p className="text-sm text-[#8E8E8E]">No pieces with a 3D model for this room yet.</p>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {catalogItems.filter((c) => !pickerQ || c.name.toLowerCase().includes(pickerQ.toLowerCase())).map((c) => (
                  <button key={c.sku} onClick={() => placeFromCatalog(c)} className="text-left group">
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
      )}
    </Shell>
  )
}
