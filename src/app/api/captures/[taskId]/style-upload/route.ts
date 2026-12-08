import { NextRequest, NextResponse } from 'next/server'
import { styleImageUpload } from '@/lib/designs'
import { designError, signIn, tokenOf } from '@/lib/designErrors'

export const dynamic = 'force-dynamic'

// GET /api/captures/:taskId/style-upload?format=jpeg|png|webp — where the
// browser PUTs a Reference Style photo for a whole-room design (the app's
// uploadStyleImage step 1). The PUT goes straight to S3 with exactly the
// returned content_type; the design is then started with its image_key.
export async function GET(req: NextRequest, ctx: { params: Promise<{ taskId: string }> }) {
  const { taskId } = await ctx.params
  const token = tokenOf(req)
  if (!token) return signIn()
  const format = req.nextUrl.searchParams.get('format')
  if (format !== 'jpeg' && format !== 'png' && format !== 'webp') return NextResponse.json({ message: 'Use a JPEG, PNG or WebP photo.' }, { status: 400 })
  try {
    const cap = await styleImageUpload(token, taskId, format)
    const up = cap.style_image_upload
    if (!up) return NextResponse.json({ message: 'A reference photo is not available for this room.', code: 'ROOM_NOT_EMPTY' }, { status: 409 })
    return NextResponse.json(up)
  } catch (e) {
    return designError(e, 'Could not prepare the photo upload.')
  }
}
