'use client'

import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { toast } from '@/components/Toast'
import { Button } from '@/components/Section'
import Tip from '@/components/Tip'
import { THEMES, type ThemeId } from '@/lib/designs'
import { clearPendingGuestWholeRoom, peekPendingGuestWholeRoom } from '@/lib/guest'

// Whole room, the app's form (RoomDesignParts mode === 'whole'): a theme, free
// text, a Reference Style photo when the room allows it, bed size in a
// bedroom, and whether to design around the pieces already there. Starting is
// immediate (no confirm); the design renders by itself in 20–30 minutes.

const BED_SIZES = ['king', 'queen', 'full'] as const
const MAX_PHOTO_BYTES = 10 * 1024 * 1024
const PHOTO_FORMATS: Record<string, 'jpeg' | 'png' | 'webp'> = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' }

const photoFormat = (f: File) => PHOTO_FORMATS[f.type] ?? ({ jpg: 'jpeg', jpeg: 'jpeg', png: 'png', webp: 'webp' } as const)[f.name.split('.').pop()?.toLowerCase() ?? ''] ?? null

export default function WholeRoomPanel({
  roomType,
  taskId,
  token,
  customStyleAvailable,
  hasRoomPieces,
  runInProgress,
  guest = false,
  onSignIn,
  onStarted,
}: {
  roomType: string
  taskId: string
  token: string
  customStyleAvailable: boolean
  hasRoomPieces: boolean
  runInProgress: boolean
  /** The guest version: Whole room needs sign-in; the form is kept and filled in again after. */
  guest?: boolean
  onSignIn?: (form: { style: string; prompt: string; bedSize: string; keepExisting: boolean }) => void
  onStarted: (designId: string) => void
}) {
  const [style, setStyle] = useState<ThemeId | 'custom'>('piano')
  const [prompt, setPrompt] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [photoUrl, setPhotoUrl] = useState<string | null>(null)
  const [bed, setBed] = useState<(typeof BED_SIZES)[number]>('queen')
  const [keep, setKeep] = useState(false)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const bedroom = roomType.replace(/_/g, '-') === 'bedroom'

  // Filled in again after a guest signed in (the app's wholeRoomPrefill; the photo is not kept).
  useEffect(() => {
    if (guest) return
    const p = peekPendingGuestWholeRoom()
    if (!p || p.roomType.replace(/_/g, '-') !== roomType.replace(/_/g, '-')) return
    clearPendingGuestWholeRoom()
    if (THEMES.some((t) => t.id === p.style)) setStyle(p.style as ThemeId)
    setPrompt(p.prompt)
    if ((BED_SIZES as readonly string[]).includes(p.bedSize)) setBed(p.bedSize as (typeof BED_SIZES)[number])
    setKeep(p.keepExisting)
  }, [guest, roomType])

  const pickPhoto = (f: File | null) => {
    if (!f) return
    if (!photoFormat(f)) {
      toast.error('Use a JPEG, PNG or WebP photo.')
      return
    }
    if (f.size > MAX_PHOTO_BYTES) {
      toast.error('That photo is too large (10 MB at most).')
      return
    }
    if (photoUrl) URL.revokeObjectURL(photoUrl)
    setPhoto(f)
    setPhotoUrl(URL.createObjectURL(f))
    setStyle('custom')
  }
  const clearPhoto = () => {
    if (photoUrl) URL.revokeObjectURL(photoUrl)
    setPhoto(null)
    setPhotoUrl(null)
    if (style === 'custom') setStyle('piano')
  }

  const start = async () => {
    if (guest) {
      onSignIn?.({ style: style === 'custom' ? 'piano' : style, prompt, bedSize: bed, keepExisting: keep })
      return
    }
    if (style === 'custom' && !photo) {
      fileRef.current?.click()
      return
    }
    setBusy(true)
    try {
      let imageKey: string | undefined
      if (style === 'custom' && photo) {
        // The app's uploadStyleImage: ask where to put it, PUT it there with exactly that content type, send its key.
        const r = await fetch(`/api/captures/${taskId}/style-upload?format=${photoFormat(photo)}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
        const up = await r.json().catch(() => ({}))
        if (!r.ok) {
          toast.error(up?.message || 'Could not upload the photo.')
          return
        }
        if (typeof up.max_bytes === 'number' && photo.size > up.max_bytes) {
          toast.error(`That photo is too large (${Math.floor(up.max_bytes / 1024 / 1024)} MB at most).`)
          return
        }
        const put = await fetch(up.upload_url, { method: 'PUT', headers: { 'Content-Type': up.content_type }, body: photo }).catch(() => null)
        if (!put?.ok) {
          toast.error('The photo could not be uploaded. Try again, or pick a style instead.')
          return
        }
        imageKey = up.image_key
      }
      const r = await fetch('/api/designs/create', {
        method: 'POST',
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ task_id: taskId, kind: 'whole', style, image_key: imageKey, prompt: prompt.trim() || undefined, bed_size: bedroom ? bed : undefined, keep_existing: keep }),
      })
      const body = await r.json().catch(() => ({}))
      if (!r.ok) {
        toast.error(body?.message || 'Could not start the design.')
        return
      }
      toast.success('Designing your room. Its progress shows under Designs.')
      onStarted(body.design_id)
    } catch {
      toast.error('Could not reach the design service.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm mb-2">Style</p>
        <div className="grid grid-cols-4 gap-3">
          {THEMES.map((t) => (
            <Tip key={t.id} text={`${t.name}: the AI furnishes your room in this style.`}>
              <button onClick={() => setStyle(t.id)} className="text-center w-full">
                <div className={`aspect-square rounded-full overflow-hidden border-2 ${style === t.id ? 'border-[#D1903E]' : 'border-transparent'}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={t.image} alt="" className="w-full h-full object-cover" />
                </div>
                <p className={`text-[11px] mt-1 ${style === t.id ? 'text-[#10182B]' : 'text-[#8E8E8E]'}`}>{t.name}</p>
              </button>
            </Tip>
          ))}
        </div>
      </div>

      <div>
        <p className="text-sm mb-2">Other preferences</p>
        <textarea value={prompt} onChange={(e) => setPrompt(e.target.value.slice(0, 500))} rows={3} placeholder="Anything else? A reading corner, pet-friendly pieces…" className="w-full border border-[#e1e1e1] px-3 py-2 text-sm" />
        <p className="text-[11px] text-[#8E8E8E] text-right">{prompt.length}/500</p>
      </div>

      {customStyleAvailable && (
        <div>
          <p className="text-sm mb-2">Reference Style</p>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => pickPhoto(e.target.files?.[0] ?? null)} />
          {photoUrl ? (
            <div className={`relative border-2 ${style === 'custom' ? 'border-[#D1903E]' : 'border-dashed border-[#e1e1e1]'}`}>
              <button onClick={() => setStyle((s) => (s === 'custom' ? 'piano' : 'custom'))} className="block w-full" title={style === 'custom' ? 'Using your photo' : 'Use your photo instead of a style'}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photoUrl} alt="" className="w-full aspect-[16/9] object-cover" />
              </button>
              <button onClick={clearPhoto} className="absolute top-2 right-2 bg-white/90 rounded-full p-1" aria-label="Remove the photo"><X size={14} /></button>
            </div>
          ) : (
            <button onClick={() => fileRef.current?.click()} className="w-full border-2 border-dashed border-[#e1e1e1] p-4 text-center">
              <span className="inline-block px-3 py-1.5 text-xs bg-[#10182B] text-white rounded-full">Upload a style or room you like</span>
              <p className="text-[11px] text-[#8E8E8E] mt-2">Optional · we&apos;ll use it as your reference</p>
            </button>
          )}
        </div>
      )}

      {bedroom && (
        <div>
          <p className="text-sm mb-2">Bed size</p>
          <div className="flex gap-2">
            {BED_SIZES.map((b) => (
              <button key={b} onClick={() => setBed(b)} className={`px-4 py-1.5 text-xs border capitalize ${bed === b ? 'bg-[#10182B] text-white border-[#10182B]' : 'border-[#e1e1e1]'}`}>{b}</button>
            ))}
          </div>
        </div>
      )}

      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="mt-1 accent-[#D1903E]" />
        <span>
          <span className="text-sm">Keep existing furniture</span>
          <span className="block text-[11px] text-[#8E8E8E]">{hasRoomPieces ? 'Design around the pieces you already have.' : 'This room has no pieces of its own, so this makes no difference.'}</span>
        </span>
      </label>

      <Button className="w-full" onClick={start} disabled={busy || (runInProgress && !guest)}>
        {guest ? 'Sign in to design the whole room' : busy ? 'Starting…' : style === 'custom' && !photo ? 'Choose a photo' : 'Design the whole room'}
      </Button>
      <p className="text-[11px] text-[#8E8E8E]">{guest ? 'Whole room is for signed-in customers. Your choices here are kept for after you sign in.' : runInProgress ? 'Still working on this room. Start when its current design is done.' : 'Takes about 20 to 30 minutes. Its photos are made automatically, for free.'}</p>
    </div>
  )
}
