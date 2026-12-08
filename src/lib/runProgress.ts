// A design run's progress bar and caption, the app's way (philo-homes-mobile
// services/designRunProgress): the backend's `progress` when it sends one,
// else time against how long a run usually takes. Pure: no React, no network.
// The web polls every 10 s, so it shows the backend's own percent as is
// (the app also moves the bar between polls).

/** The `progress` object of a design that is running (rooms API). */
export type RunProgressInfo = {
  server_time: string
  steps?: Array<{ key: string; label: string }>
  current_key?: string
  waiting_for_machine?: boolean
  /** 0-99 at server_time. */
  percent: number
  eta_seconds: { low: number; high: number } | null
  slow?: boolean
}

export type RunLike = {
  design_type: string
  status: string
  created_at: string
  request?: Record<string, unknown> | null
  render_status?: string | null
  stage?: string | null
  progress?: RunProgressInfo | null
}

// A whole room's measured p50 is 4.8 min (dev, 2026-11-24..12-02); preparing
// a room's pieces ~7 min; a render ~2.5 min.
const USUAL_MS = { whole_room: 5 * 60000, prepare: 7 * 60000, render: 3 * 60000 }

/** The backend's design `stage` keys. */
const STAGE_TEXT: Record<string, string> = {
  PREPARING_INPUTS: 'Preparing your room',
  WAITING_FOR_GPU: 'Waiting for a free machine',
  PHOTOGRAPHING_PIECES: 'Photographing your furniture',
  DESIGNING: 'Choosing furniture',
  RENDERING: 'Rendering photos',
  MATCHING: 'Finding matching pieces',
}

export type RunProgress = {
  /** 0..0.99: never full before the backend says done. */
  fraction: number
  stage: string
  minutesLeft: number | null
  /** true: from the backend's progress; false: estimated from the clock. */
  live: boolean
}

export function runProgress(d: RunLike, now = Date.now()): RunProgress {
  const p = d.progress
  if (p && typeof p.percent === 'number') {
    const step = p.steps?.find((s) => s.key === p.current_key)?.label
    return {
      fraction: Math.min(0.99, Math.max(0, p.percent / 100)),
      stage: p.waiting_for_machine ? 'Waiting for a free machine' : step || (d.stage && STAGE_TEXT[d.stage]) || 'Working',
      minutesLeft: p.eta_seconds ? Math.ceil(p.eta_seconds.high / 60) : null,
      live: true,
    }
  }
  const started = Date.parse(d.created_at)
  const elapsed = Number.isFinite(started) ? Math.max(0, now - started) : 0
  const rendering = d.render_status === 'RUNNING' && !(d.status === 'RUNNING' || d.status === 'PREPARING')
  const usual = rendering ? USUAL_MS.render : d.status === 'PREPARING' ? USUAL_MS.prepare : d.design_type === 'whole_room' ? USUAL_MS.whole_room : USUAL_MS.prepare
  // A render's own start is not sent; it is counted from now on.
  const fraction = rendering ? 0.5 : Math.min(0.95, elapsed / usual)
  const backendStage = d.stage ? STAGE_TEXT[d.stage] ?? null : null
  let stage: string
  if (backendStage) stage = backendStage
  else if (rendering) stage = 'Rendering photos'
  else if (d.status === 'PREPARING') stage = 'Preparing your room'
  else if (d.design_type === 'whole_room' && d.request?.template)
    // Swap: its pieces are placed, nothing chosen or rendered.
    stage = fraction < 0.6 ? 'Preparing your room' : 'Placing the pieces'
  else if (d.design_type === 'whole_room') stage = fraction < 0.6 ? 'Preparing your room' : fraction < 0.8 ? 'Choosing furniture' : 'Rendering photos'
  else stage = 'Working'
  const left = rendering ? null : Math.ceil((usual - elapsed) / 60000)
  return { fraction, stage, minutesLeft: left !== null && left > 0 ? left : null, live: false }
}

/** The caption under the bar: the step and the time left. */
export function runCaption(p: RunProgress): string {
  if (p.live) return p.minutesLeft ? `${p.stage} · about ${p.minutesLeft} min left` : `${p.stage} · almost done`
  return p.minutesLeft ? `${p.stage} · about ${p.minutesLeft} min left (estimated)` : `${p.stage} · almost done`
}
