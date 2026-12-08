import { NextRequest, NextResponse } from 'next/server'
import { guestSession, PipelineError } from '@/lib/designs'
import { tokenOf } from '@/lib/designErrors'

export const dynamic = 'force-dynamic'

// POST /api/guest/session — a guest token from the rooms API (the app's
// guestSession). With the old token as bearer the guest keeps the same
// user_id and sample rooms. Nothing to do with Medusa: a guest shops anonymously.
export async function POST(req: NextRequest) {
  try {
    const s = await guestSession(tokenOf(req))
    return NextResponse.json(s)
  } catch (e) {
    const status = e instanceof PipelineError ? e.status : 502
    return NextResponse.json({ message: 'The guest version is not available right now. Please sign in or try again later.' }, { status: status >= 500 ? 502 : status })
  }
}
