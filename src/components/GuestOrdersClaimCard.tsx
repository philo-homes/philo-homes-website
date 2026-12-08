'use client'
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useEffect, useState } from 'react'
import { Mail } from 'lucide-react'
import { Button } from '@/components/Section'
import { ApiError, claimGuestOrders, countGuestOrders, sendGuestOrdersCode } from '@/lib/medusa'

// The app's GuestOrdersClaimCard, at the top of My Orders: this email placed
// orders as a guest before the account existed; a code we email adds them.
// Shows nothing when there is nothing to claim.
export default function GuestOrdersClaimCard({ onClaimed }: { onClaimed: () => void }) {
  const [count, setCount] = useState(0)
  const [code, setCode] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<'send' | 'claim' | null>(null)

  const refresh = () => countGuestOrders().then(setCount).catch(() => setCount(0))
  useEffect(() => {
    refresh()
  }, [])

  if (count === 0) return null

  const send = async () => {
    setBusy('send')
    setError('')
    try {
      const r = await sendGuestOrdersCode()
      if (!r.sent && r.count === 0) {
        setCount(0)
        return
      }
      setNote('We emailed you a 6-digit code. It expires in 15 minutes.')
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 429 && typeof e.body?.retry_after_seconds === 'number') {
        setNote(`A code was sent recently. You can ask for a new one in ${Math.ceil(e.body.retry_after_seconds / 60)} min.`)
      } else {
        setError(e?.message || 'Could not send the code.')
      }
    } finally {
      setBusy(null)
    }
  }

  const claim = async () => {
    setBusy('claim')
    setError('')
    try {
      await claimGuestOrders(code)
      setCount(0)
      onClaimed()
    } catch (e: any) {
      const left = e instanceof ApiError ? e.body?.attempts_left : undefined
      setError(`${e?.message || 'Could not add the orders.'}${typeof left === 'number' ? ` ${left === 1 ? '1 try left.' : `${left} tries left.`}` : ''}`)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="bg-[#FCF9F2] p-5 mb-6 text-sm">
      <p className="flex items-center gap-2" style={{ fontFamily: "'Henry Trial', serif" }}><Mail size={16} /> Add your earlier orders</p>
      <p className="text-[#4B4B4B] mt-1">
        This email placed {count === 1 ? '1 earlier order' : `${count} earlier orders`} as a guest. Enter the code we email you to add {count === 1 ? 'it' : 'them'} to this account.
      </p>
      <div className="flex flex-wrap items-center gap-3 mt-3">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="6-digit code"
          className="border border-[#e1e1e1] px-3 py-2 w-36 tracking-widest"
        />
        <Button onClick={claim} disabled={code.length !== 6 || busy !== null}>{busy === 'claim' ? 'Adding…' : 'Add'}</Button>
        <button onClick={send} disabled={busy !== null} className="underline text-xs">{busy === 'send' ? 'Sending…' : note ? 'Send a new code' : 'Email me a code'}</button>
      </div>
      {note && <p className="text-xs text-[#4B4B4B] mt-2">{note}</p>}
      {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
    </div>
  )
}
