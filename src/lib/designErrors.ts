/* eslint-disable @typescript-eslint/no-explicit-any */
// The app's messages for the rooms API's error codes (useRoomDesigns submit,
// explainSaveError, startRender), for the website's API routes.
import { NextRequest, NextResponse } from 'next/server'
import { PipelineError } from './designs'

export const tokenOf = (req: NextRequest) => req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || null
export const signIn = () => NextResponse.json({ message: 'Sign in first.' }, { status: 401 })

const MESSAGES: Record<string, string> = {
  // Starting a design.
  RUN_IN_PROGRESS: 'Still working on this room. Try again when its current design is done.',
  DESIGNS_NOT_SUPPORTED: 'Designs for this kind of room are coming soon.',
  NOT_ENOUGH_PIECES: 'Not enough pieces yet. Make a whole-room design or your own design first.',
  NO_SAME_KIND_IN_SHOP: 'The shop has nothing of this kind yet. Pick another kind of furniture.',
  USER_DESIGN_IN_PROGRESS: 'Another design of yours is being made. Try again when it is done.',
  ROOM_NOT_EMPTY: 'A reference photo only works for an empty room. Pick a style instead.',
  STYLE_IMAGE_NOT_FOUND: 'The photo did not arrive. Choose it again.',
  STYLE_IMAGE_TOO_LARGE: 'That photo is too large (10 MB at most).',
  STYLE_IMAGE_INVALID: 'That photo could not be read. Use a JPEG, PNG or WebP.',
  SAMPLE_ROOM_UNAVAILABLE: 'There is no sample room of this kind yet.',
  GUEST_NOT_ALLOWED: 'Sign in to do this. The guest version is for trying designs in the sample rooms.',
  GUEST_DESIGN_LIMIT: 'The guest version makes a few designs a day. Sign in to keep designing.',
  // Saving.
  VERSION_CONFLICT: 'This design changed somewhere else (in the app?). Reload it and try again.',
  RENDER_RUNNING: 'This design is being rendered. Try again when the photos are done.',
  DESIGN_BUSY: 'This design is still being made. Try again in a minute.',
  // Rendering.
  INSUFFICIENT_COINS: 'Not enough coins for the photos. Nothing was charged.',
  SIGN_IN_REQUIRED: 'Sign in to render photos.',
  COINS_UNAVAILABLE: 'Rendering is not available right now. Nothing was charged. Try again later.',
  NOTHING_TO_RENDER: 'Nothing new to render: the photos already show this version.',
}
// Codes whose own explanation (detail) is the best message.
const SHOW_DETAIL = new Set(['POSE_REQUIRED', 'PLACEMENT_INVALID', 'SCALE_INVALID'])

/** The rooms API's error as { message, code } with the app's wording, or a generic one. */
export function designError(e: any, fallback: string) {
  if (!(e instanceof PipelineError)) return NextResponse.json({ message: 'Could not reach the design service.' }, { status: 502 })
  const { code, userMessage, detail, currentVersion } = e.info
  let message = fallback
  if (e.status === 401) message = 'Sign in first.'
  else if (e.status === 403 || e.status === 404) message = 'Not found.'
  else if (code && SHOW_DETAIL.has(code) && detail) message = detail
  else if (code && MESSAGES[code]) message = MESSAGES[code]
  else if (userMessage && [409, 422, 503, 504].includes(e.status)) message = userMessage
  else if (detail && [409, 422].includes(e.status)) message = detail
  return NextResponse.json({ message, code, current_version: currentVersion }, { status: e.status === 403 ? 404 : e.status })
}
