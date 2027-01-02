/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server'
import { createDesign, deleteDesign, listDesigns, putScene } from '@/lib/designs'
import { designError, signIn, tokenOf } from '@/lib/designErrors'
import { SWAP_PREFIX, swapTemplate, templateIdOf } from '@/lib/swapTemplates'
import { THEMES } from '@/lib/designs'

export const dynamic = 'force-dynamic'

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : undefined)

// POST /api/designs/create — the app's two ways of starting a design here:
//  { task_id, kind: 'replace', node, category? }     Replace a piece: suggestions for one of the room's pieces
//  { task_id, kind: 'add', categories: [..] }         Add a piece: suggestions of up to 3 kinds
//  { task_id, kind: 'manual', name, scene }           Save Design after replacing: a manual design and its scene
//  { task_id, kind: 'swap', template_id }             Swap the whole room: the backend places a template's pieces (about 5 min)
//  { task_id, kind: 'whole', style, image_key?, prompt?, bed_size?, keep_existing }
//                                                     Whole room: the AI furnishes the room in a theme, or after a Reference Style photo (20–30 min)
export async function POST(req: NextRequest) {
  const token = tokenOf(req)
  if (!token) return signIn()
  const b = await req.json().catch(() => ({}))
  const taskId = str(b?.task_id, 100)
  if (!taskId) return NextResponse.json({ message: 'Which room?' }, { status: 400 })

  try {
    if (b.kind === 'replace') {
      if (!Number.isInteger(b.node) || b.node < 0) return NextResponse.json({ message: 'Pick a piece of your room.' }, { status: 400 })
      const category = str(b.category, 100)
      const d = await createDesign(token, taskId, { design_type: 'single_item', mode: 'replace', node: b.node, ...(category ? { category } : {}) })
      return NextResponse.json(slim(d))
    }
    if (b.kind === 'add') {
      const cats = Array.isArray(b.categories) ? b.categories.map((c: unknown) => str(c, 100)).filter(Boolean).slice(0, 3) : []
      const d = await createDesign(token, taskId, { design_type: 'single_item', mode: 'add', ...(cats.length ? { categories: cats } : {}) })
      return NextResponse.json(slim(d))
    }
    if (b.kind === 'manual') {
      const scene = b.scene
      if (!scene || !Array.isArray(scene.furnitureUrls) || !Array.isArray(scene.hiddenRoomNodes)) {
        return NextResponse.json({ message: 'Nothing to save.' }, { status: 400 })
      }
      const base = str(b.name, 200)?.slice(0, 80)
      // A name already taken gets " (2)", " (3)"... as in the app. Design
      // myself sends no name (the app's saveArrangement): "My own design".
      let d: any = null
      for (let n = 1; n <= 6 && !d; n++) {
        try {
          d = await createDesign(token, taskId, { design_type: 'manual', ...(base ? { name: n === 1 ? base : `${base} (${n})` } : {}) })
        } catch (e: any) {
          if (!base || e?.status !== 409 || n === 6) throw e
        }
      }
      try {
        return NextResponse.json(slim(await putScene(token, d.design_id, d.version ?? 0, scene)))
      } catch (e) {
        // Do not leave the empty design behind: saving again makes another.
        await deleteDesign(token, d.design_id).catch(() => {})
        throw e
      }
    }
    if (b.kind === 'swap') {
      const tpl = swapTemplate(str(b.template_id, 50))
      if (!tpl) return NextResponse.json({ message: 'Pick a template.' }, { status: 400 })
      if (tpl.skus.length === 0) return NextResponse.json({ message: `${tpl.name} cannot be applied yet.`, code: 'TEMPLATE_COMING_SOON' }, { status: 400 })
      // One design per template per room (the app's askTemplate): a second
      // Apply would only make the same placement again, and cost a run.
      const have = (await listDesigns(token, taskId).catch(() => [])).find((d) => d.status !== 'FAILED' && d.status !== 'DELETED' && templateIdOf(d) === tpl.id)
      if (have) {
        const running = have.status === 'RUNNING' || have.status === 'PREPARING'
        return NextResponse.json(
          { message: running ? `A design of ${tpl.name} is being made for this room.` : `This room already has a design of ${tpl.name}.`, code: 'TEMPLATE_EXISTS', design_id: have.design_id },
          { status: 409 },
        )
      }
      const d = await createDesign(token, taskId, { design_type: 'whole_room', template: { id: tpl.id, skus: tpl.skus }, name: `${SWAP_PREFIX}${tpl.name}` })
      return NextResponse.json(slim(d))
    }
    if (b.kind === 'whole') {
      const style = str(b.style, 30)
      const imageKey = str(b.image_key, 200)
      const theme = THEMES.find((t) => t.id === style)
      if (!theme && !(style === 'custom' && imageKey)) return NextResponse.json({ message: 'Pick a style.' }, { status: 400 })
      const prompt = str(b.prompt, 500)
      const bed = str(b.bed_size, 10)
      const body: Record<string, unknown> = {
        design_type: 'whole_room',
        ...(theme ? { design_style: theme.id } : { style: { type: 'custom', image_key: imageKey } }),
        ...(prompt ? { custom_prompt: prompt } : {}),
        ...(bed && ['king', 'queen', 'full'].includes(bed) ? { bed_size: bed } : {}),
        keep_existing_furniture: b.keep_existing === true,
      }
      const d = await createDesign(token, taskId, body)
      return NextResponse.json(slim(d))
    }
    return NextResponse.json({ message: 'Unknown kind of design.' }, { status: 400 })
  } catch (e) {
    return designError(e, b.kind === 'manual' ? 'Could not save the design.' : 'Could not start the design.')
  }
}

const slim = (d: any) => ({
  design_id: d.design_id,
  status: d.status,
  version: d.version ?? 0,
  result: d.result ?? null,
  error: d.error_info ?? null,
})
