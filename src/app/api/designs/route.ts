/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server'
import { customerFromToken, designPreview, designStyle, guestRooms, listDesigns, listRoomsWithSamples } from '@/lib/designs'
import { designMode, designsSupported } from '@/lib/designModes'

export const dynamic = 'force-dynamic'

// GET /api/designs — the signed-in customer's rooms (the app's Rooms: room type
// → room → designs), each with the designs on its current capture, newest
// first, and the mode that made each (the app's five modes).
export async function GET(req: NextRequest) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? null
  if (!token) return NextResponse.json({ message: 'Sign in to see your designs.' }, { status: 401 })
  // The guest version: the guest's token (from the rooms API) and id, and
  // their sample rooms (the app's guestRooms); `reset` once per sitting.
  const guestUser = req.headers.get('x-guest-user')
  let customer = null
  if (!guestUser) {
    try {
      customer = await customerFromToken(token)
    } catch {
      return NextResponse.json({ message: 'Could not reach your account. Try again in a minute.' }, { status: 502 })
    }
  }
  if (!guestUser && !customer) return NextResponse.json({ message: 'Sign in to see your designs.' }, { status: 401 })
  const userId = customer?.id ?? guestUser!

  const startedAt = Date.now()
  let rooms
  try {
    rooms = guestUser
      ? await guestRooms(token, guestUser, req.headers.get('x-guest-reset') === '1')
      : // With a sample room of every type that has one (the app gives every signed-in customer those to play with).
        await listRoomsWithSamples(token, userId)
  } catch (e: any) {
    return NextResponse.json({ message: e?.message ?? 'Could not load your rooms.' }, { status: 502 })
  }

  const out = await Promise.all(
    rooms.map(async (room) => {
      const ready = !!room.current_capture
      // null: could not be loaded, which the page must not show as "no designs".
      const listed = ready && designsSupported(room.room_type) ? await listDesigns(token, room.current_capture!.task_id).catch(() => null) : []
      const designs = listed ?? []
      return {
        room_id: room.room_id,
        task_id: room.current_capture?.task_id ?? null,
        name: room.name,
        room_type: room.room_type,
        created_at: room.created_at,
        cover_url: room.cover_url,
        ready,
        sample: !!room.sample,
        unseen: room.result_unseen === true,
        build_state: room.build_state ?? (ready ? 'READY' : null),
        designs_supported: designsSupported(room.room_type),
        designs_failed: listed === null,
        designs: designs
          // Like the app: a single-item run whose candidates were never picked and
          // saved (no scene) — incl. Add a piece suggestions — is not a design of theirs.
          .filter((d) => d.status !== 'DELETED' && !(d.design_type === 'single_item' && !d.scene_url))
          .map((d) => ({
            design_id: d.design_id,
            mode: designMode(d),
            design_type: d.design_type,
            design_style: designStyle(d),
            created_at: d.created_at,
            status: d.status,
            name: d.name,
            unseen: d.result_unseen === true,
            preview: designPreview(d) ?? room.cover_url,
          }))
          .filter((d) => d.mode)
          .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? '')),
      }
    }),
  )
  out.sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
  console.log(`[designs] ${guestUser ? 'guest' : 'customer'}=${userId} rooms=${out.length} designs=${out.reduce((n, r) => n + r.designs.length, 0)} in ${Date.now() - startedAt}ms`)
  return NextResponse.json({ rooms: out })
}
