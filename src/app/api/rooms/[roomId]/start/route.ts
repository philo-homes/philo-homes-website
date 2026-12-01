import { NextRequest, NextResponse } from 'next/server'
import { getCapture, getRoom, listCategories } from '@/lib/designs'
import { designError, signIn, tokenOf } from '@/lib/designErrors'
import { designsSupported } from '@/lib/designModes'

export const dynamic = 'force-dynamic'

// GET /api/rooms/:roomId/start — what a new Replace / Add a piece design starts
// from: the room as captured (its current capture), its own pieces and the
// kinds of furniture the shop can suggest.
export async function GET(req: NextRequest, ctx: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await ctx.params
  const token = tokenOf(req)
  if (!token) return signIn()
  try {
    const room = await getRoom(token, roomId)
    const taskId = room.current_capture_id ?? room.current_capture?.task_id
    if (!taskId) return NextResponse.json({ message: "This room's 3D model isn't ready yet." }, { status: 409 })
    const [capture, categories] = await Promise.all([getCapture(token, taskId), listCategories(token, room.room_type).catch(() => [])])
    return NextResponse.json({
      room: { room_id: room.room_id, name: room.name, room_type: room.room_type, designs_supported: designsSupported(room.room_type) },
      task_id: taskId,
      // Signed, on the room bucket (CORS allows the site).
      room_url: capture.room_glb,
      room_length: capture.room_length,
      room_width: capture.room_width,
      // Only furniture can be replaced (the app's replaceable rows).
      room_furniture: (capture.room_furniture ?? []).filter((p) => p.group === 'furniture'),
      // The app's fallback when the service does not answer.
      categories: categories.length ? categories : ['Nightstand', 'Chair', 'Side Table', 'Lamp'],
    })
  } catch (e) {
    return designError(e, 'Could not load this room.')
  }
}
