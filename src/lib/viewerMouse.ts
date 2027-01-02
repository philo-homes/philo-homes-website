// Mouse clicks for the app's viewer page (public/app-viewer/viewer.html).
//
// The page may pick pieces on touchstart/touchend only, which a mouse never
// sends. A quick click on its canvas is repeated here as that pair of events.
// Newer app viewers listen for pointer events and pick on the click itself:
// those have already reported a pick by the time the button is up, and the
// click is then left alone (repeating it would unselect the piece again).
// Kept outside viewer.html, which scripts/sync-app-viewer.mjs regenerates.

// The page's own limits for a tap (tapToSelect / tapToPick).
const MAX_MS = 350
const MAX_MOVE = 12
const PICKS = new Set(['selected', 'confirmed', 'pieceTapped'])

/** Call once per page load, with the iframe's window. */
export function forwardMouseClicks(win: Window) {
  const bridge = (win as unknown as { ReactNativeWebView?: { postMessage: (data: string) => void } }).ReactNativeWebView
  if (!bridge) return
  let down: { x: number; y: number; at: number } | null = null
  let picked = false

  const post = bridge.postMessage
  bridge.postMessage = (data) => {
    try {
      if (PICKS.has(JSON.parse(data)?.type)) picked = true
    } catch {
      // not JSON: not a pick
    }
    post.call(bridge, data)
  }

  // pointerdown, in the capture phase at the window: before any of the page's own handlers.
  win.addEventListener('pointerdown', (e) => {
    picked = false
    down = e.pointerType === 'mouse' && e.button === 0 && (e.target as Element)?.tagName === 'CANVAS' ? { x: e.clientX, y: e.clientY, at: Date.now() } : null
  }, true)
  // mouseup, in the bubble phase at the window: after all of them.
  win.addEventListener('mouseup', (e) => {
    const from = down
    down = null
    if (!from || picked || !e.target) return
    if (Date.now() - from.at >= MAX_MS || Math.abs(e.clientX - from.x) + Math.abs(e.clientY - from.y) > MAX_MOVE) return
    for (const type of ['touchstart', 'touchend']) {
      const ev = new Event(type, { bubbles: true, cancelable: true })
      e.target.dispatchEvent(Object.assign(ev, { clientX: e.clientX, clientY: e.clientY }))
    }
  })
}
