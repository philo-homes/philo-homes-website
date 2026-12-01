import { NextRequest, NextResponse } from 'next/server'
import { putSelection } from '@/lib/designs'
import { designError, signIn, tokenOf } from '@/lib/designErrors'

export const dynamic = 'force-dynamic'

const vec3 = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n))

// PUT /api/designs/:designId/selection { sku, base_version, position?, rotation? }
// Add a piece: the suggested piece where the customer placed it (cm, Z-up;
// rotation [0, 0, radians]). The rooms API checks it stands inside the room.
export async function PUT(req: NextRequest, ctx: { params: Promise<{ designId: string }> }) {
  const { designId } = await ctx.params
  const token = tokenOf(req)
  if (!token) return signIn()
  const b = await req.json().catch(() => null)
  if (!b || typeof b.sku !== 'string' || !b.sku || !Number.isInteger(b.base_version)) {
    return NextResponse.json({ message: 'Nothing to save.' }, { status: 400 })
  }
  if ((b.position !== undefined && !vec3(b.position)) || (b.rotation !== undefined && !vec3(b.rotation))) {
    return NextResponse.json({ message: 'The piece has no valid position.' }, { status: 400 })
  }
  try {
    const d = await putSelection(token, designId, { sku: b.sku, base_version: b.base_version, position: b.position, rotation: b.rotation })
    return NextResponse.json({ design_id: d.design_id, version: d.version ?? 0 })
  } catch (e) {
    return designError(e, 'Could not save the piece.')
  }
}
