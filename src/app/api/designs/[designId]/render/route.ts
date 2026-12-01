import { NextRequest, NextResponse } from 'next/server'
import { startRender } from '@/lib/designs'
import { designError, signIn, tokenOf } from '@/lib/designErrors'

export const dynamic = 'force-dynamic'

// POST /api/designs/:designId/render — photos of the design's newest version.
// May cost coins (the rooms API reserves them and gives them back if it fails).
export async function POST(req: NextRequest, ctx: { params: Promise<{ designId: string }> }) {
  const { designId } = await ctx.params
  const token = tokenOf(req)
  if (!token) return signIn()
  try {
    const d = await startRender(token, designId)
    return NextResponse.json({ render_status: d.render_status ?? 'RUNNING' })
  } catch (e) {
    return designError(e, 'Could not start the render.')
  }
}
