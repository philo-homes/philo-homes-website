import { NextRequest, NextResponse } from 'next/server'
import { getCapture, getRoom, listCategories, listDesigns } from '@/lib/designs'
import { designError, signIn, tokenOf } from '@/lib/designErrors'
import { designsSupported } from '@/lib/designModes'
import { templateIdOf } from '@/lib/swapTemplates'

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
    const [capture, categories, designs] = await Promise.all([
      getCapture(token, taskId),
      listCategories(token, room.room_type).catch(() => []),
      listDesigns(token, taskId).catch(() => []),
    ])
    const live = designs.filter((d) => d.status !== 'DELETED')
    return NextResponse.json({
      room: { room_id: room.room_id, name: room.name, room_type: room.room_type, designs_supported: designsSupported(room.room_type) },
      task_id: taskId,
      // Signed, on the room bucket (CORS allows the site).
      room_url: capture.room_glb,
      room_length: capture.room_length,
      room_width: capture.room_width,
      // Only furniture can be replaced (the app's replaceable rows).
      room_furniture: (capture.room_furniture ?? []).filter((p) => p.group === 'furniture'),
      // Every piece the room came with: movable and deletable when designing it yourself.
      room_pieces: capture.room_furniture ?? [],
      // Whole room: whether a Reference Style photo may be used (the backend decides).
      custom_style_available: capture.custom_style_available === true,
      is_sample: !!room.sample,
      // The app's fallback when the service does not answer.
      categories: categories.length ? categories : ['Nightstand', 'Chair', 'Side Table', 'Lamp'],
      // Swap the whole room: templates this room already has a design of (one per template), and whether a run is going.
      templates_used: live.filter((d) => d.status !== 'FAILED' && templateIdOf(d)).map((d) => ({ template_id: templateIdOf(d)!, design_id: d.design_id, status: d.status })),
      run_in_progress: live.some((d) => d.status === 'RUNNING' || d.status === 'PREPARING'),
    })
  } catch (e) {
    return designError(e, 'Could not load this room.')
  }
}
