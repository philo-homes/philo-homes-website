'use client'

import { useEffect, useRef, useState } from 'react'
import { Button, Field } from '@/components/Section'
import { confirmEmailCode, sendEmailCode } from '@/lib/medusa'

const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.')

// A new account proves it owns its email with a 6-digit code before it can build rooms or
// make designs. Skippable: the account works for shopping without it.
export default function VerifyEmail({ email, onDone }: { email: string; onDone: () => void }) {
  const [code, setCode] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const sentOnce = useRef(false)

  const run = async (job: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await job()
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }
  const send = () => run(async () => setNote(await sendEmailCode()))

  useEffect(() => {
    // React mounts twice in development: one email is enough.
    if (sentOnce.current) return
    sentOnce.current = true
    void send()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="max-w-md mx-auto">
      <h1 className="text-3xl text-center" style={{ fontFamily: "'Henry Trial', serif" }}>Verify your email</h1>
      <p className="text-center text-sm text-[#4B4B4B] mt-2">Enter the 6-digit code we sent to {email}. You only do this once.</p>
      <form
        className="mt-8 space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await confirmEmailCode(code)
            onDone()
          })
        }}
      >
        <Field
          label="6-digit code"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        />
        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : note && <p className="text-sm text-[#4B4B4B]">{note}</p>}
        <Button type="submit" disabled={busy || code.length !== 6} className="w-full">Verify</Button>
      </form>
      <button type="button" disabled={busy} onClick={send} className="block mx-auto mt-4 text-sm text-[#4B4B4B] underline">Send a new code</button>
      <button type="button" onClick={onDone} className="block mx-auto mt-2 text-xs text-[#4B4B4B] underline">Later (you need it to build rooms and make designs)</button>
    </div>
  )
}
