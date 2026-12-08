// How designs are grouped, the app's way (philo-homes-mobile RoomDesignParts
// designsForMode, useRoomDesigns isReplaceDesign, swapTemplates isSwapDesign,
// roomHome roomTypeLabel). Pure: used by the API routes and the pages.

export type DesignModeKey = 'whole' | 'replace' | 'add' | 'manual' | 'swap'

/** The app's five design modes, in the app's order. */
export const DESIGN_MODES: ReadonlyArray<{ key: DesignModeKey; label: string; blurb: string; tip: string }> = [
  {
    key: 'whole',
    label: 'Whole room',
    blurb: 'The AI furnishes the whole room in a style.',
    tip: 'Whole room: AI designs your whole room in a style you choose. Its photos are made automatically.',
  },
  {
    key: 'replace',
    label: 'Replace a piece',
    blurb: 'Pieces of your room swapped for ones from the shop.',
    tip: 'Replace a piece: choose pieces of your room and swap them for furniture from our shop.',
  },
  {
    key: 'add',
    label: 'Add a piece',
    blurb: 'A piece from the shop added to your room.',
    tip: 'Add a piece: pick kinds of furniture, get suggestions from our shop, and place one in your room.',
  },
  {
    key: 'manual',
    label: 'Design myself',
    blurb: 'Rooms you designed yourself with pieces from the shop.',
    tip: 'Design myself: pick furniture from our shop and arrange it in your room in 3D yourself.',
  },
  {
    key: 'swap',
    label: 'Swap the whole room',
    blurb: 'Your room furnished from a template.',
    tip: 'Swap the whole room: try a ready-made style in your room. Its pieces stand where yours do.',
  },
]

export const modeLabel = (k: string | null | undefined) => DESIGN_MODES.find((m) => m.key === k)?.label ?? 'Design'

/** A manual design saved from Replace a piece / Swap whole room carries this name prefix. */
const REPLACE_PREFIX = 'Replace: '
const SWAP_PREFIX = 'Swap: '
const ADD_PREFIX = 'Add: '

type DesignLike = {
  design_type: string
  name: string | null
  request?: Record<string, any> | null // eslint-disable-line @typescript-eslint/no-explicit-any
  result?: { mode?: string } | null
}

/** Which of the five modes made this design (null: none the customer would recognise). */
export function designMode(d: DesignLike): DesignModeKey | null {
  // A whole-room design made from a template is a Swap (the app's isSwapDesign).
  if (d.design_type === 'whole_room') return d.request?.template ? 'swap' : 'whole'
  if (d.design_type === 'manual') {
    if (d.name?.startsWith(SWAP_PREFIX)) return 'swap'
    if (d.name?.startsWith(REPLACE_PREFIX)) return 'replace'
    if (d.name?.startsWith(ADD_PREFIX)) return 'add'
    return 'manual'
  }
  if (d.design_type === 'single_item') {
    const m = d.result?.mode ?? d.request?.mode
    return m === 'replace' || m === 'add' ? m : null
  }
  return null
}

const ROOM_TYPE_LABELS: Record<string, string> = { 'living-dining-room': 'Living & dining room' }

/** "living-room" → "Living room" (the app's roomTypeLabel). */
export function roomTypeLabel(roomType: string | null | undefined): string {
  if (!roomType) return 'Room'
  if (ROOM_TYPE_LABELS[roomType]) return ROOM_TYPE_LABELS[roomType]
  const words = roomType.replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Room types that can be viewed but not designed yet (the app's DESIGNLESS_ROOM_TYPES). */
export const designsSupported = (roomType: string | null | undefined) => roomType !== 'studio'
