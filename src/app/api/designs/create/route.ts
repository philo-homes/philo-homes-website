/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server'
import { createDesign, deleteDesign, putScene } from '@/lib/designs'
import { designError, signIn, tokenOf } from '@/lib/designErrors'

export const dynamic = 'force-dynamic'

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : undefined)

// POST /api/designs/create — the app's two ways of starting a design here:
//  { task_id, kind: 'replace', node, category? }     Replace a piece: suggestions for one of the room's pieces
//  { task_id, kind: 'add', categories: [..] }         Add a piece: suggestions of up to 3 kinds
//  { task_id, kind: 'manual', name, scene }           Save Design after replacing: a manual design and its scene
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
      const base = (str(b.name, 200) ?? 'Replace').slice(0, 80)
      // A name already taken gets " (2)", " (3)"... as in the app.
      let d: any = null
      for (let n = 1; n <= 6 && !d; n++) {
        try {
          d = await createDesign(token, taskId, { design_type: 'manual', name: n === 1 ? base : `${base} (${n})` })
        } catch (e: any) {
          if (e?.status !== 409 || n === 6) throw e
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
