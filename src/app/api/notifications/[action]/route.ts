import { NextRequest, NextResponse } from 'next/server'
import { customerFromToken, listUnseen, markSeen, presence } from '@/lib/designs'
import { signIn, tokenOf } from '@/lib/designErrors'

export const dynamic = 'force-dynamic'

// Task-done notifications, the app's src/notifications, for the web:
//   GET  /api/notifications/unseen            results (rooms, designs) finished and not opened since
//   POST /api/notifications/seen { kind, id } the customer opened it ("New" goes away everywhere)
//   POST /api/notifications/presence { state, install_id }  "in the app right now" (then a finished result needs no email)
// All best-effort against the rooms API; the browser never sees a hard error.
async function who(req: NextRequest) {
  const token = tokenOf(req)
  if (!token) return null
  const guest = req.headers.get('x-guest-user')
  if (guest) return { token, userId: guest }
  const c = await customerFromToken(token)
  return c ? { token, userId: c.id } : null
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  const { action } = await ctx.params
  const w = await who(req)
  if (!w) return signIn()
  if (action !== 'unseen') return NextResponse.json({ message: 'Unknown.' }, { status: 404 })
  const r = await listUnseen(w.token, w.userId).catch(() => ({ rooms: [], designs: [] }))
  return NextResponse.json({ rooms: r.rooms ?? [], designs: r.designs ?? [] })
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  const { action } = await ctx.params
  const w = await who(req)
  if (!w) return signIn()
  const b = await req.json().catch(() => ({}))
  if (action === 'seen') {
    if ((b.kind !== 'room' && b.kind !== 'design') || typeof b.id !== 'string') return NextResponse.json({ message: 'What was seen?' }, { status: 400 })
    await markSeen(w.token, w.userId, b.kind, b.id).catch(() => undefined)
    return NextResponse.json({ ok: true })
  }
  if (action === 'presence') {
    if ((b.state !== 'active' && b.state !== 'background') || typeof b.install_id !== 'string') return NextResponse.json({ message: 'Which state?' }, { status: 400 })
    await presence(w.token, w.userId, b.install_id, b.state).catch(() => undefined)
    return NextResponse.json({ ok: true })
  }
  return NextResponse.json({ message: 'Unknown.' }, { status: 404 })
}
