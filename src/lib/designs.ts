/* eslint-disable @typescript-eslint/no-explicit-any */
// Server-side helpers for the pipeline v2 rooms API (the same API the app uses
// for Rooms and designs). Never imported by client components — see
// src/app/api/designs/*. Every call forwards the customer's Medusa token; the
// API checks that the caller owns the user, room or design in the path.
import { MEDUSA_PUBLISHABLE_KEY, MEDUSA_URL, PIPELINE_API } from './config'
import type { RunProgressInfo } from './runProgress'

/** One piece in a design's scene.json (catalog sku; centimetres, pipeline frame, Z-up). */
export type FurnitureItem = {
  id: string
  name?: string
  price?: number | null
  image?: string | null
  url: string
  position: number[]
  rotation: number[]
  scale: number[]
}
export type SceneJson = { roomUrl: string | null; furnitureUrls: FurnitureItem[]; hiddenRoomNodes?: number[] }

/** One piece the room came with (the capture's room/furniture.json). */
export type RoomFurniturePiece = {
  node: number
  name: string
  category: string
  group: string
  image_url: string | null
  /** false: the shop has nothing of this kind (Replace offers only another kind). */
  same_kind_available?: boolean | null
  kind_plural?: string | null
}

export type CaptureSummary = {
  task_id: string
  status: string
  room_glb: string | null
  room_length: number | null
  room_width: number | null
  room_height: number | null
}
export type RoomRecord = {
  room_id: string
  room_type: string
  name: string | null
  created_at: string
  cover_url: string | null
  current_capture: CaptureSummary | null
  /** GET /v1/rooms/{id} only (it has no current_capture). */
  current_capture_id?: string | null
  design_count: number
  /** READY, UPLOADING, NOT_BUILT, QUEUED, BUILDING or FAILED (absent on an older backend). */
  build_state?: string
  /** GET /v1/rooms/{id} only: every capture, newest first. */
  captures?: CaptureSummary[]
}
export type Design = {
  design_id: string
  task_id: string
  room_id: string
  design_type: 'whole_room' | 'single_item' | 'manual' | string
  status: 'DRAFT' | 'PREPARING' | 'RUNNING' | 'COMPLETE' | 'FAILED' | 'DELETED' | string
  name: string | null
  request: Record<string, any> | null
  created_at: string
  completed_at: string | null
  scene_url: string | null
  render_urls: string[] | null
  thumbnail_url: string | null
  scene?: SceneJson | null
  error_info: string | null
  /** single_item: the candidates (`mode` says add or replace); whole_room: `furniture_list`, what was placed or left out. */
  result?: (SingleItemResult & { furniture_list?: FurnitureList | null }) | null
  /** scene.json's version; every save sends it back as base_version. */
  version?: number
  /** POST /v1/designs/{id}/render: RUNNING, COMPLETE or FAILED (null before the first). */
  render_status?: string | null
  render_version?: number | null
  render_error?: string | null
  /** Which part of its run a design being made is in (e.g. DESIGNING); absent on an older backend. */
  stage?: string | null
  /** The backend's weighted progress of the run, when it sends one. */
  progress?: RunProgressInfo | null
}

/** A whole-room design's result.furniture_list: what the placement left out (the Swap outcome). */
export type FurnitureList = {
  skipped?: Array<{ name?: string; label?: string; reason?: string }>
  unresolved?: unknown[]
  auto_added?: Array<{ label?: string }>
}

/** A shop piece a single_item design suggests (no position: the room decides). */
export type Candidate = {
  sku: string
  name: string
  category: string
  price: number | null
  original_price: number | null
  image_url: string | null
  model_3d_url: string
  rank?: number
  close_match?: boolean
}
/** A single_item design's result (the app's SingleItemResponse). */
export type SingleItemResult = {
  mode?: string
  status?: 'completed' | 'no_better_match' | 'no_candidates' | string
  message?: string | null
  category?: string | null
  candidates?: Candidate[]
  categories?: Array<{ category: string; auto_filled?: boolean; reason?: string | null; candidates: Candidate[] }>
}
/** GET /v1/captures/{id}/designs `coins`: what a render the customer asks for costs. */
export type CoinTerms = { enabled: boolean; render_cost: number; sign_in_required: boolean }

/** GET /v1/catalog/furniture: shop items with a 3D model, for placing by hand. */
export type CatalogItem = {
  sku: string
  name: string
  category: string
  price: number | null
  original_price: number | null
  image_url: string | null
  model_3d_url: string
}

export class PipelineError extends Error {
  constructor(message: string, public status: number, public body = '') {
    super(message)
  }
  /** The rooms API's error envelope: top-level code / user_message / detail (or detail.code). */
  get info(): { code: string | null; userMessage: string | null; detail: string | null; currentVersion: number | null } {
    try {
      const b = JSON.parse(this.body)
      const d = b?.detail
      const code = b?.code ?? (typeof d === 'object' ? d?.code : null) ?? null
      const detail = typeof d === 'string' ? d : typeof d?.message === 'string' ? d.message : null
      const cv = b?.current_version ?? (typeof d === 'object' ? d?.current_version : null)
      return { code: typeof code === 'string' ? code : null, userMessage: b?.user_message ?? (typeof d === 'object' ? d?.user_message : null) ?? null, detail, currentVersion: typeof cv === 'number' ? cv : null }
    } catch {
      return { code: null, userMessage: null, detail: null, currentVersion: null }
    }
  }
}

const withTimeout = async (url: string, ms: number, init?: RequestInit) => {
  const c = new AbortController()
  const t = setTimeout(() => c.abort(), ms)
  try {
    return await fetch(url, { ...init, signal: c.signal, cache: 'no-store' })
  } finally {
    clearTimeout(t)
  }
}

// Who is calling? Resolve the bearer token to a Medusa customer: the rooms API
// is keyed by the Medusa customer id.
export async function customerFromToken(token: string | null): Promise<{ id: string; email: string; metadata?: Record<string, any> | null } | null> {
  if (!token) return null
  const res = await withTimeout(`${MEDUSA_URL}/store/customers/me`, 15000, {
    headers: { 'x-publishable-api-key': MEDUSA_PUBLISHABLE_KEY, Authorization: `Bearer ${token}` },
  })
  if (!res.ok) return null
  const data = await res.json()
  return data.customer ?? null
}

async function call<T>(token: string, method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown, ms = 30000): Promise<T> {
  const res = await withTimeout(`${PIPELINE_API}${path}`, ms, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  if (!res.ok) {
    console.warn('[rooms-api]', method, path, res.status, text.slice(0, 300))
    throw new PipelineError(`${method} ${path} failed: ${res.status}`, res.status, text)
  }
  return (text ? JSON.parse(text) : {}) as T
}

const enc = encodeURIComponent

export const listRooms = (token: string, userId: string) =>
  call<{ rooms: RoomRecord[] }>(token, 'GET', `/v1/users/${enc(userId)}/rooms`).then((r) => r.rooms ?? [])

export const getRoom = (token: string, roomId: string) => call<RoomRecord>(token, 'GET', `/v1/rooms/${enc(roomId)}`)

/** Designs on one capture (a room's current one), newest first. */
export const listDesigns = (token: string, taskId: string) =>
  call<{ designs: Design[] }>(token, 'GET', `/v1/captures/${enc(taskId)}/designs`, undefined, 60000).then((r) => r.designs ?? [])

/** Designs on one capture with the render price (`coins`). */
export const listDesignsWithCoins = (token: string, taskId: string) =>
  call<{ designs: Design[]; coins?: CoinTerms | null }>(token, 'GET', `/v1/captures/${enc(taskId)}/designs`, undefined, 60000)

/** POST /v1/captures/{task_id}/designs: single_item answers with its candidates (or PREPARING). */
export const createDesign = (token: string, taskId: string, body: Record<string, unknown>) =>
  call<Design>(token, 'POST', `/v1/captures/${enc(taskId)}/designs`, body, 45000)

/** PUT /v1/designs/{id}/selection: put a suggested piece in the design (a pose for add). */
export const putSelection = (token: string, designId: string, body: { sku: string; base_version: number; position?: number[]; rotation?: number[] }) =>
  call<Design>(token, 'PUT', `/v1/designs/${enc(designId)}/selection`, body)

/** POST /v1/designs/{id}/render: photos of the design's newest version (may cost coins). */
export const startRender = (token: string, designId: string) => call<Design>(token, 'POST', `/v1/designs/${enc(designId)}/render`, undefined, 30000)

/** GET /v1/single-item/categories: the kinds of furniture Add/Replace can look for. */
export const listCategories = (token: string, roomType?: string) =>
  call<{ categories: string[] }>(token, 'GET', `/v1/single-item/categories${roomType ? `?room_type=${enc(roomType)}` : ''}`, undefined, 15000).then((r) => r.categories ?? [])

/** One design; its `scene` is scene.json with roomUrl signed. */
export const getDesign = (token: string, designId: string) => call<Design>(token, 'GET', `/v1/designs/${enc(designId)}`)

/** GET /v1/captures/{task_id}: room_furniture is the room's own pieces (null until prepared). */
export const getCapture = (token: string, taskId: string) =>
  call<CaptureSummary & { room_id?: string; room_furniture: RoomFurniturePiece[] | null }>(token, 'GET', `/v1/captures/${enc(taskId)}`, undefined, 15000)

/** PUT /v1/designs/{id}/scene: the design's next version. 409 when base_version is stale. */
export const putScene = (token: string, designId: string, baseVersion: number, scene: Pick<SceneJson, 'furnitureUrls' | 'hiddenRoomNodes'>) =>
  call<Design>(token, 'PUT', `/v1/designs/${enc(designId)}/scene`, { base_version: baseVersion, scene })

export const listCatalog = (token: string, params: { q?: string; room_type?: string; limit?: number }) => {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString()
  return call<{ items: CatalogItem[]; total: number }>(token, 'GET', `/v1/catalog/furniture${qs ? `?${qs}` : ''}`)
}

export const renameDesign = (token: string, designId: string, name: string) =>
  call<Design>(token, 'PATCH', `/v1/designs/${enc(designId)}`, { name })

export const deleteDesign = (token: string, designId: string) => call<unknown>(token, 'DELETE', `/v1/designs/${enc(designId)}`)

/** A design's preview: the customer's own thumbnail, else its first render. */
export const designPreview = (d: Design) => d.thumbnail_url || d.render_urls?.[0] || null

/** A whole-room design's style: a theme name, or the customer's own photo. */
export function designStyle(d: Design): string | null {
  if (d.request?.style?.type === 'custom') return 'Your style'
  return typeof d.request?.design_style === 'string' ? d.request.design_style : null
}
