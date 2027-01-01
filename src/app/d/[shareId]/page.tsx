import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import Shell from '@/components/Shell'
import { PIPELINE_API } from '@/lib/config'
import { roomTypeLabel } from '@/lib/designModes'
import { SITE_NAME, SITE_URL } from '@/lib/site'

/**
 * A shared design: philo.homes/d/<share_id>. Public, no sign-in: the pipeline API's
 * GET /v1/shares/{share_id} (pipeline-backend app/services/design_share.py) answers a
 * snapshot the owner made in the app -- the pictures (watermarked copies), the room's
 * type, the style and the shopping list -- and nothing of the owner or the room's name.
 * Rendered on the server so WeChat, iMessage and the like show the first picture.
 */

export const dynamic = 'force-dynamic'

type Params = Promise<{ shareId: string }>

type Share = {
  share_id: string
  url: string
  app_url: string
  title: string
  room_type: string
  style: string
  style_name: string
  picture_urls: string[]
  products: { sku: string; name?: string | null; quantity: number; handle?: string | null }[]
  created_at: string
  status: 'active' | 'revoked'
}

async function loadShare(shareId: string): Promise<Share | null> {
  if (!/^[a-z0-9]{8,32}$/i.test(shareId)) return null
  try {
    const res = await fetch(`${PIPELINE_API}/v1/shares/${encodeURIComponent(shareId.toLowerCase())}`, {
      headers: { Accept: 'application/json' },
      // The picture links are signed for an hour; a minute's cache keeps them fresh.
      next: { revalidate: 60 },
    })
    if (!res.ok) return null
    const share = (await res.json()) as Share
    return share?.status === 'active' ? share : null
  } catch {
    return null
  }
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { shareId } = await params
  const share = await loadShare(shareId)
  if (!share) return { title: 'Shared design', robots: { index: false } }
  const title = `${share.title} · ${SITE_NAME}`
  const pieces = share.products.reduce((n, p) => n + p.quantity, 0)
  const description = `A ${share.style_name.toLowerCase()} ${roomTypeLabel(share.room_type).toLowerCase()} designed with ${SITE_NAME}${
    pieces ? `, with ${pieces} piece${pieces === 1 ? '' : 's'} you can shop` : ''
  }.`
  const image = share.picture_urls[0]
  const path = `/d/${share.share_id}`
  return {
    title,
    description,
    robots: { index: false, follow: true },
    alternates: { canonical: path },
    openGraph: { type: 'website', url: path, title, description, images: image ? [{ url: image, alt: share.title }] : undefined },
    twitter: { card: image ? 'summary_large_image' : 'summary', title, description, images: image ? [image] : undefined },
  }
}

export default async function SharedDesignPage({ params }: { params: Params }) {
  const { shareId } = await params
  const share = await loadShare(shareId)
  if (!share) notFound()
  const [cover, ...more] = share.picture_urls
  const room = roomTypeLabel(share.room_type)

  return (
    <Shell>
      <p className="text-xs text-[#8E8E8E] mb-4">
        <Link href="/">Home</Link> / Shared design
      </p>
      <div className="mb-8">
        <p className="text-xs uppercase tracking-[0.2em] text-[#8E8E8E]">
          {share.style_name} · {room}
        </p>
        <h1 className="text-3xl md:text-4xl mt-2" style={{ fontFamily: "'Henry Trial', serif" }}>
          {share.title}
        </h1>
        <p className="text-sm text-[#4B4B4B] mt-2 max-w-xl">
          Designed in the {SITE_NAME} app. Every piece below is in the shop, ready to see in your own room.
        </p>
      </div>

      {cover && (
        <div className="grid md:grid-cols-12 gap-3 mb-12">
          <div className={`${more.length ? 'md:col-span-8' : 'md:col-span-12'} aspect-[16/10] overflow-hidden bg-[#F5F4F0]`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a signed S3 URL, not a configured image host */}
            <img src={cover} alt={share.title} className="w-full h-full object-cover" />
          </div>
          {more.length > 0 && (
            <div className="md:col-span-4 grid grid-cols-2 md:grid-cols-1 gap-3">
              {more.slice(0, 3).map((url, i) => (
                <div key={url} className="aspect-[16/10] overflow-hidden bg-[#F5F4F0]">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a signed S3 URL, not a configured image host */}
                  <img src={url} alt={`${share.title}, picture ${i + 2}`} className="w-full h-full object-cover" />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <section className="mb-14">
        <h2 className="text-xl mb-4" style={{ fontFamily: "'Henry Trial', serif" }}>
          Shop the look
        </h2>
        {share.products.length === 0 ? (
          <p className="text-sm text-[#4B4B4B]">This design has no shop pieces yet.</p>
        ) : (
          <ul className="divide-y divide-[#EEEEEE] border-y border-[#EEEEEE]">
            {share.products.map((p) => (
              <li key={p.sku} className="flex items-center justify-between py-3 text-sm">
                <span>
                  {p.name || p.sku}
                  {p.quantity > 1 && <span className="text-[#8E8E8E]"> × {p.quantity}</span>}
                </span>
                <Link href={`/shop/${encodeURIComponent(p.handle || p.sku)}`} className="underline underline-offset-4 hover:text-[#C37933]">
                  View
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="bg-[#F5F4F0] p-6 md:p-10 text-center">
        <h2 className="text-2xl mb-2" style={{ fontFamily: "'Henry Trial', serif" }}>
          Design your own room
        </h2>
        <p className="text-sm text-[#4B4B4B] max-w-lg mx-auto mb-5">
          Scan your room with the {SITE_NAME} app, try furniture in it in 3D, and order what you like.
        </p>
        <Link href="/" className="inline-block bg-[#101A2E] text-white text-sm px-5 py-3">
          Get started at {SITE_URL.replace('https://', '')}
        </Link>
      </section>
    </Shell>
  )
}
