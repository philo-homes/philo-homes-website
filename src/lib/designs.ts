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
export type SceneJson = { roomUrl: string | null; furnitureUrls: FurnitureItem[]; hiddenRoomNodes?: number[]; movedRoomNodes?: unknown[] }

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
  /** Whether a whole-room design may take the customer's own style photo (the backend decides; absent: no). */
  custom_style_available?: boolean
  is_empty?: boolean | null
  /** The build or design finished (ready or failed) and the customer has not opened it since (task-done notifications). */
  result_unseen?: boolean
  result_finished_at?: string | null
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
  /** The backend's template room copied for this customer (one per room type). */
  sample?: boolean
  sample_outdated?: boolean
  result_unseen?: boolean
  result_finished_at?: string | null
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
  result_unseen?: boolean
  result_finished_at?: string | null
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
export type CoinTerms = {
  enabled: boolean
  render_cost: number
  /** What a render really takes: 0 in the free trial. Older backends do not send it. */
  charge?: number
  sign_in_required: boolean
}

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
  if (res.status === 401) return null
  if (!res.ok) throw new Error(`Medusa customer lookup failed: ${res.status}`)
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

/**
 * POST /v1/rooms {sample: true}: the customer's sample room of this type,
 * copied from the backend's template room the first time (then the same
 * room). 404 SAMPLE_ROOM_UNAVAILABLE: no template for this type.
 */
export const sampleRoom = (token: string, userId: string, roomType: string) =>
  call<{ room_id: string; sample?: boolean | null; room?: RoomRecord | null }>(token, 'POST', '/v1/rooms', { user_id: userId, room_type: roomType, input_type: 'video', sample: true }, 60000)
export const deleteRoom = (token: string, roomId: string) => call<unknown>(token, 'DELETE', `/v1/rooms/${enc(roomId)}`)

/** Room types with a sample room (the app's SAMPLE_ROOM_TYPES): one each for every signed-in customer, to play with like a guest does. */
export const SAMPLE_ROOM_TYPES = ['bedroom', 'living-room', 'dining-room', 'living-dining-room']

/**
 * The customer's rooms with a sample room of every type that has one; missing
 * ones are copied (the app's withSampleRooms). Never throws: without sample
 * rooms the customer still has their own.
 */
export async function listRoomsWithSamples(token: string, userId: string): Promise<RoomRecord[]> {
  const rooms = await listRooms(token, userId)
  // An older backend does not know `sample` (its records carry no flag) and would make an empty room.
  if (rooms.length && !rooms.some((r) => r.sample !== undefined)) return rooms
  const have = new Set(rooms.filter((r) => r.sample).map((r) => r.room_type))
  const missing = SAMPLE_ROOM_TYPES.filter((t) => !have.has(t))
  if (!missing.length) return rooms
  const made = await Promise.all(
    missing.map(async (t) => {
      try {
        const r = await sampleRoom(token, userId, t)
        if (r.sample !== true) {
          await deleteRoom(token, r.room_id).catch(() => undefined)
          return null
        }
        return r.room ?? null
      } catch {
        return null
      }
    }),
  )
  if (!made.some(Boolean)) return rooms
  return listRooms(token, userId).catch(() => rooms)
}

/** Guest session (the app's guestSession): POST /v1/guest/session; renewing with the old token keeps the same user_id. */
export async function guestSession(oldToken: string | null) {
  const res = await withTimeout(`${PIPELINE_API}/v1/guest/session`, 15000, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(oldToken ? { Authorization: `Bearer ${oldToken}` } : {}) },
    body: '{}',
  })
  const text = await res.text()
  if (!res.ok) throw new PipelineError(`POST /v1/guest/session failed: ${res.status}`, res.status, text)
  return JSON.parse(text) as { user_id: string; token: string; expires_at: string }
}
/** POST /v1/guest/rooms: the guest's sample rooms (copied the first time); reset drops the designs a previous sitting left. */
export const guestRooms = (token: string, userId: string, reset: boolean) =>
  call<{ rooms: RoomRecord[] }>(token, 'POST', '/v1/guest/rooms', { user_id: userId, reset }, 60000).then((r) => r.rooms ?? [])

/** GET /v1/captures/{id}?style_image_upload=jpeg|png|webp: where the browser PUTs the Reference Style photo. */
export const styleImageUpload = (token: string, taskId: string, format: 'jpeg' | 'png' | 'webp') =>
  call<CaptureSummary & { style_image_upload?: { upload_url: string; image_key: string; content_type: string; expires_in_seconds: number; max_bytes: number } }>(
    token, 'GET', `/v1/captures/${enc(taskId)}?style_image_upload=${format}`, undefined, 15000)

// Task-done notifications (the app's src/notifications): "New" on results the customer has not opened; all best-effort.
export const markSeen = (token: string, userId: string, kind: 'room' | 'design', id: string) =>
  call<unknown>(token, 'POST', '/v1/notifications/seen', { user_id: userId, kind, id }, 10000)
export type UnseenResult = { rooms: Array<{ room_id: string; task_id?: string; room_type?: string; name?: string; outcome: 'ready' | 'failed'; result_finished_at: string }>; designs: Array<{ design_id: string; room_id: string; outcome: 'ready' | 'failed'; result_finished_at: string }> }
export const listUnseen = (token: string, userId: string) => call<UnseenResult>(token, 'GET', `/v1/notifications/unseen?user_id=${enc(userId)}`, undefined, 10000)
export const presence = (token: string, userId: string, installId: string, state: 'active' | 'background') =>
  call<unknown>(token, 'POST', '/v1/notifications/presence', { user_id: userId, install_id: installId, state }, 10000)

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
export const putScene = (token: string, designId: string, baseVersion: number, scene: Pick<SceneJson, 'furnitureUrls' | 'hiddenRoomNodes' | 'movedRoomNodes'>) =>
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

/** Whole room themes (the app's themes.ts): every room type offers the same four; the id is what the backend takes as design_style. */
export const THEMES = [
  { id: 'piano', name: 'Modern Piano', image: '/images/themes/piano.jpg' },
  { id: 'violin', name: 'Classical Violin', image: '/images/themes/violin.jpg' },
  { id: 'space', name: 'Moon Landing', image: '/images/themes/space.jpg' },
  { id: 'cowboy', name: 'Modern Cowboy', image: '/images/themes/cowboy.jpg' },
] as const
export type ThemeId = (typeof THEMES)[number]['id']
export const themeName = (id: string | null | undefined) => THEMES.find((t) => t.id === id)?.name ?? id ?? null

/** A whole-room design's style: a theme name, or the customer's own photo. */
export function designStyle(d: Design): string | null {
  if (d.request?.style?.type === 'custom') return 'Your style'
  return typeof d.request?.design_style === 'string' ? themeName(d.request.design_style) : null
}
