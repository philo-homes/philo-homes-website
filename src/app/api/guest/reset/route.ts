import { NextRequest, NextResponse } from 'next/server'
import { guestRooms } from '@/lib/designs'
import { signIn, tokenOf } from '@/lib/designErrors'

export const dynamic = 'force-dynamic'

// POST /api/guest/reset { user_id } — on leaving the guest version (sign in,
// sign up): drop the guest's designs and running work (the app's
// deleteGuestDesigns). Best-effort; the guest session itself is kept.
export async function POST(req: NextRequest) {
  const token = tokenOf(req)
  if (!token) return signIn()
  const userId = String((await req.json().catch(() => ({})))?.user_id ?? '')
  if (!userId) return NextResponse.json({ message: 'Which guest?' }, { status: 400 })
  await guestRooms(token, userId, true).catch(() => undefined)
  return NextResponse.json({ ok: true })
}
