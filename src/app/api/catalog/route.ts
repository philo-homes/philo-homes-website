import { NextRequest, NextResponse } from 'next/server'
import { listCatalog } from '@/lib/designs'
import { designError } from '@/lib/designErrors'

export const dynamic = 'force-dynamic'

// GET /api/catalog?q=&room_type= — shop pieces with a 3D model, to place in a
// design (the rooms API catalog the app's "Design myself" uses).
export async function GET(req: NextRequest) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || null
  if (!token) return NextResponse.json({ message: 'Sign in first.' }, { status: 401 })
  const sp = req.nextUrl.searchParams
  try {
    const q = sp.get('q') ?? undefined
    const roomType = sp.get('room_type') ?? undefined
    let r = await listCatalog(token, { q, room_type: roomType, limit: 200 })
    // The dev catalog's pieces carry no room type yet, so the filter finds
    // nothing: offer the whole catalog rather than an empty picker.
    if (roomType && (r.items ?? []).length === 0) {
      const all = await listCatalog(token, { q, limit: 200 })
      // Keep the pieces whose space_type matches the room (LIVING_ROOM ~ living-room) when any do.
      const want = roomType.toUpperCase().replace(/-/g, '_')
      const mine = (all.items ?? []).filter((it) => (it as { space_type?: string }).space_type?.toUpperCase() === want)
      r = mine.length ? { ...all, items: mine, total: mine.length } : all
    }
    return NextResponse.json(r)
  } catch (e) {
    return designError(e, 'Could not load the catalog.')
  }
}
