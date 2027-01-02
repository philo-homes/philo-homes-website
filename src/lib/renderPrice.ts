// What "Render photos" asks before rendering: the app's rules
// (philo-homes-mobile src/services/renderPrice.ts). A missing price never
// means free: without terms the customer sees the usual price and the balance
// is checked. Pure, so the page and a plain script can both use it.
import type { CoinTerms } from './designs'

/** The app's COIN_RENDER_COST: the price when the backend names none. */
export const COIN_RENDER_COST = 100

/** Reads the backend's `coins` defensively: anything malformed counts as missing. */
export function parseCoinTerms(raw: unknown): CoinTerms | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.enabled !== 'boolean') return null
  return {
    enabled: r.enabled,
    render_cost: typeof r.render_cost === 'number' && r.render_cost > 0 ? r.render_cost : COIN_RENDER_COST,
    ...(typeof r.charge === 'number' && r.charge >= 0 ? { charge: r.charge } : {}),
    sign_in_required: r.sign_in_required === true,
  }
}

/** While testing: the price shows but a render takes nothing (backend COIN_RENDER_CHARGE=0). */
const isFreeTrial = (t: CoinTerms | null) => !!t?.enabled && t.charge === 0

const renderCost = (t: CoinTerms | null) => (t?.enabled ? t.render_cost : COIN_RENDER_COST)

/** Whether to ask Medusa for the balance first. */
export const needsBalance = (t: CoinTerms | null) => !t || (t.enabled && !isFreeTrial(t) && !t.sign_in_required)

/** The price beside the button ('' when the backend says renders are free). */
export function priceLabel(t: CoinTerms | null): string {
  if (t && !t.enabled) return ''
  return isFreeTrial(t) ? `Free while we are testing (${renderCost(t)} coins after launch)` : `${renderCost(t)} coins`
}

/** The question to confirm, or why the render is refused. available: the customer's coins, null when unknown. */
export function renderPrompt(t: CoinTerms | null, available: number | null): { kind: 'confirm' | 'refuse'; message: string } {
  if (t && !t.enabled) return { kind: 'confirm', message: 'Render photos of this design? This takes a few minutes.' }
  const cost = renderCost(t)
  if (isFreeTrial(t)) return { kind: 'confirm', message: `Render photos of this design? Free while we are testing: after launch a render costs ${cost} coins.` }
  if (t?.sign_in_required) return { kind: 'refuse', message: 'Sign in to render photos.' }
  if (available !== null && available < cost) return { kind: 'refuse', message: `Rendering costs ${cost} coins; you have ${available}.` }
  return { kind: 'confirm', message: `Render photos of this design for ${cost} coins?${available !== null ? ` You have ${available}.` : ''} If it fails, the coins are given back.` }
}
