/* eslint-disable @typescript-eslint/no-explicit-any */
// Swap the whole room ("Use a template" in the app): a template is a set of
// shop pieces in one style. Applied to a room, the backend makes a whole-room
// design from the template's skus (POST designs {design_type: 'whole_room',
// template: {id, skus}}), placing those products in the empty room. It runs
// in the background (about 5 minutes) and does not render by itself; photos
// come from Render photos, like Replace / Add / Design myself designs.
//
// Same list as the app (philo-homes-mobile RoomHomeScreen MOCK_TEMPLATES +
// swapTemplates TEMPLATE_SKUS / TEMPLATE_ROOM_TYPE). The living-room templates
// have no skus yet: shown, but cannot be applied. Pure: used by the API routes
// and the pages.

export type SwapTemplate = {
  id: string
  name: string
  blurb: string
  badge?: string
  image: string
  /** Room type it is for (app key: 'bedroom', 'living-room'). */
  roomType: string
  /** Catalog skus the backend places; empty = coming soon. */
  skus: string[]
}

const T = '/images/templates'

export const SWAP_TEMPLATES: SwapTemplate[] = [
  {
    id: 'warm',
    name: 'Warm Minimal',
    blurb: 'Oak, linen and a low bed',
    image: `${T}/bedroom-1-template.jpg`,
    roomType: 'bedroom',
    skus: [
      'B01001005001M013OGADGRCWCPT',
      // Dev test bed made from the showcase's demo model (the shop never sold the original).
      'SYN-TEST-BED-QN04',
      'C01001005001Y02VCKKUUE8KVLN',
      'C01001007001N01JLCNN2L0DS2W',
      'C02001001001X01O3LW993BZFET',
      'L01003005004Y01WT95QAT3QJHL',
      'N01003005001L01E7ZJKCWEY79G',
    ],
  },
  {
    id: 'coastal',
    name: 'Coastal Calm',
    blurb: 'Pale wood and soft blues',
    badge: 'New',
    image: `${T}/living-room-1-template.png`,
    roomType: 'living-room',
    skus: [],
  },
  {
    id: 'ember',
    name: 'Autumn Ember',
    blurb: 'Walnut, rust and deep pile',
    badge: 'Season',
    image: `${T}/livingroom-2-template.jpg`,
    roomType: 'living-room',
    skus: [],
  },
  {
    id: 'japandi',
    name: 'Japandi',
    blurb: 'Cane, sage and clean lines',
    image: `${T}/bedroom-2-template.png`,
    roomType: 'bedroom',
    skus: [
      'SYN-TEST-BED-QN05',
      'C01001005002L021K2EE1PL1PMS',
      // The lounge chair from the footstool's set (same fabric, dark wood).
      'C01001005002L02K4OWXHW4O16P',
      'C02001007001K01C5CCZO8UXHH8',
      'L01002007007M044XH4878F6M4V',
      'N01001007001M034T008EUCA7TG',
    ],
  },
]

export const swapTemplate = (id: string | null | undefined) => SWAP_TEMPLATES.find((t) => t.id === id) ?? null

/** A design made from a template is named "Swap: <template>". */
export const SWAP_PREFIX = 'Swap: '

/** Room types compared the same whether hyphenated or underscored. */
export const sameRoomType = (a: string, b: string) => a.toLowerCase().replace(/_/g, '-') === b.toLowerCase().replace(/_/g, '-')

/** The templates for a room, in the app's order. */
export const templatesForRoom = (roomType: string) => SWAP_TEMPLATES.filter((t) => sameRoomType(t.roomType, roomType))

/** A Swap design: a whole-room design made from a template (or, older app builds, a manual design named "Swap: …"). */
export const isSwapDesign = (d: { design_type: string; name: string | null; request?: Record<string, any> | null }) =>
  (d.design_type === 'whole_room' && !!d.request?.template) || (d.design_type === 'manual' && !!d.name?.startsWith(SWAP_PREFIX))

/** The template a Swap design was made from, if it still exists here. */
export const templateIdOf = (d: { request?: Record<string, any> | null }): string | null => {
  const id = d.request?.template?.id
  return typeof id === 'string' ? id : null
}

// ---- what a finished Swap design left out (the app's swapOutcome) -----------

export type SwapMissing = { name: string; reason: string }

const LABEL_NAMES: Record<string, string> = { table_lamp: 'Table lamp', queen_bed: 'Bed', king_bed: 'Bed', full_bed: 'Bed' }

const labelName = (label: unknown): string => {
  if (typeof label !== 'string' || !label) return 'A piece'
  if (LABEL_NAMES[label]) return LABEL_NAMES[label]
  const words = label.replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Placement's reason for a skipped piece, in the customer's words. */
const skippedReason = (reason: unknown): string => {
  const r = typeof reason === 'string' ? reason.toLowerCase() : ''
  if (/position|space|fit/.test(r)) return 'no space for it in your room'
  return "this style's layout does not place it yet"
}

/**
 * result.furniture_list of a whole-room design: pieces the placement found no
 * place for or does not place (`skipped`), products not in the shop or without
 * a 3D model (`unresolved`), and pieces the placement added that are not for
 * sale, such as a standard bed (`auto_added`, not shown in the design).
 */
export function swapOutcome(d: { design_type: string; result?: any }): { missing: SwapMissing[]; notShown: string[] } {
  const list = d.result?.furniture_list as { skipped?: any[]; unresolved?: unknown[]; auto_added?: any[] } | undefined
  if (d.design_type !== 'whole_room' || !list) return { missing: [], notShown: [] }
  const missing: SwapMissing[] = []
  for (const k of list.skipped ?? []) {
    if (!k || typeof k !== 'object') continue
    missing.push({ name: typeof k.name === 'string' && k.name ? k.name : labelName(k.label), reason: skippedReason(k.reason) })
  }
  const unresolved = (list.unresolved ?? []).filter(Boolean).length
  if (unresolved) missing.push({ name: unresolved === 1 ? '1 piece' : `${unresolved} pieces`, reason: 'not in the shop yet' })
  const notShown = (list.auto_added ?? []).filter((a) => a && typeof a === 'object').map((a) => labelName(a.label))
  return { missing, notShown }
}
