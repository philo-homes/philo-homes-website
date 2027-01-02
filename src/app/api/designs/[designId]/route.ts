/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server'
import { deleteDesign, designStyle, getCapture, getDesign, getRoom, listDesignsWithCoins, PipelineError, renameDesign } from '@/lib/designs'
import { designMode } from '@/lib/designModes'
import { isSwapDesign, swapOutcome, templateIdOf } from '@/lib/swapTemplates'

export const dynamic = 'force-dynamic'

// The rooms API checks the caller owns the design (403/404 otherwise); these
// routes only forward the customer's token and reshape the answer.
const tokenOf = (req: NextRequest) => req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || null
const fail = (e: any) => {
  const status = e instanceof PipelineError ? e.status : 502
  const message = status === 401 ? 'Sign in first.' : status === 403 || status === 404 ? 'Design not found.' : 'Could not reach the design service.'
  return NextResponse.json({ message }, { status: status === 403 ? 404 : status })
}

// GET /api/designs/:designId — the design, its scene and its room.
export async function GET(req: NextRequest, ctx: { params: Promise<{ designId: string }> }) {
  const { designId } = await ctx.params
  const token = tokenOf(req)
  if (!token) return NextResponse.json({ message: 'Sign in first.' }, { status: 401 })
  try {
    const design = await getDesign(token, designId)
    if (design.status === 'DELETED') return NextResponse.json({ message: 'Design not found.' }, { status: 404 })
    const render = {
      render_status: design.render_status ?? null,
      render_version: design.render_version ?? null,
      render_error: design.render_error ?? null,
    }
    // How far a run or render is (the app's progress bar), and, for a Swap, what the placement left out.
    const run = { created_at: design.created_at, stage: design.stage ?? null, progress: design.progress ?? null, template_id: templateIdOf(design), left_out: swapOutcome(design) }
    // ?lite=1: just enough to poll (a design being made, or its render).
    if (req.nextUrl.searchParams.get('lite')) {
      return NextResponse.json({
        design_id: design.design_id,
        status: design.status,
        design_type: design.design_type,
        version: design.version ?? 0,
        result: design.result ?? null,
        error: design.error_info,
        render_urls: design.render_urls ?? [],
        ...render,
        ...run,
      })
    }
    // A whole-room design renders by itself, for free — except a Swap (a
    // template placed in the room), whose photos are made on request, maybe
    // for coins, like the other modes.
    const canRender = design.design_type !== 'whole_room' || isSwapDesign(design)
    const [room, capture, listed] = await Promise.all([
      getRoom(token, design.room_id).catch(() => null),
      getCapture(token, design.task_id).catch(() => null),
      canRender ? listDesignsWithCoins(token, design.task_id).catch(() => null) : null,
    ])
    // The capture the design was made on (a rescan may have replaced it since).
    const cap = room?.captures?.find((c) => c.task_id === design.task_id) ?? (room?.current_capture?.task_id === design.task_id ? room.current_capture : null)
    return NextResponse.json({
      design_id: design.design_id,
      room_id: design.room_id,
      status: design.status,
      version: design.version ?? 0,
      render_running: design.render_status === 'RUNNING',
      // The room's own pieces (GLB nodes): selectable, movable and deletable in the viewer.
      room_furniture: capture?.room_furniture ?? [],
      room_furniture_failed: !capture,
      name: design.name,
      design_type: design.design_type,
      mode: designMode(design),
      design_style: designStyle(design),
      error: design.error_info,
      render_urls: design.render_urls ?? [],
      ...render,
      ...run,
      can_render: canRender,
      coins: listed?.coins ?? null,
      // roomUrl is presigned on the room bucket, which allows the site's origins (CORS).
      scene: design.scene ?? null,
      room: room && {
        room_id: room.room_id,
        name: room.name,
        room_type: room.room_type,
        room_length: cap?.room_length ?? null,
        room_width: cap?.room_width ?? null,
      },
    })
  } catch (e) {
    return fail(e)
  }
}

// PATCH /api/designs/:designId { name } — rename (the app shows the same name).
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ designId: string }> }) {
  const { designId } = await ctx.params
  const token = tokenOf(req)
  if (!token) return NextResponse.json({ message: 'Sign in first.' }, { status: 401 })
  const name = String((await req.json().catch(() => ({})))?.name ?? '').trim()
  if (!name) return NextResponse.json({ message: 'Name is empty.' }, { status: 400 })
  try {
    const d = await renameDesign(token, designId, name)
    return NextResponse.json({ name: d.name })
  } catch (e: any) {
    if (e instanceof PipelineError && (e.status === 409 || e.status === 422)) {
      return NextResponse.json({ message: e.status === 409 ? 'Another design already has that name.' : 'That name is not allowed.' }, { status: e.status })
    }
    return fail(e)
  }
}

// DELETE /api/designs/:designId — soft delete (gone from the app too).
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ designId: string }> }) {
  const { designId } = await ctx.params
  const token = tokenOf(req)
  if (!token) return NextResponse.json({ message: 'Sign in first.' }, { status: 401 })
  try {
    await deleteDesign(token, designId)
    return NextResponse.json({ success: true })
  } catch (e) {
    return fail(e)
  }
}
