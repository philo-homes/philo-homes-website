import type { Metadata } from 'next'
import { MEDUSA_PUBLISHABLE_KEY, MEDUSA_REGION_ID, MEDUSA_URL } from '@/lib/config'
import { SITE_NAME } from '@/lib/site'

/**
 * The product page is a client component, so its share preview (the title,
 * picture and price that WeChat, iMessage and the like show for a link) is
 * made here, on the server. The page itself is unchanged. Links from the app
 * carry a product id (prod_…); the shop's own links carry the handle.
 */

type Params = Promise<{ handle: string }>

type Preview = {
  id: string
  handle: string
  title: string
  description?: string | null
  thumbnail?: string | null
  images?: { url: string }[]
  variants?: { calculated_price?: { calculated_amount?: number; currency_code?: string } }[]
}

async function loadPreview(handle: string): Promise<Preview | null> {
  const headers = { 'x-publishable-api-key': MEDUSA_PUBLISHABLE_KEY }
  const fields = 'id,handle,title,description,thumbnail,*images,*variants.calculated_price'
  const sp = new URLSearchParams({ region_id: MEDUSA_REGION_ID, fields })
  try {
    if (handle.startsWith('prod_')) {
      const res = await fetch(`${MEDUSA_URL}/store/products/${encodeURIComponent(handle)}?${sp}`, {
        headers,
        next: { revalidate: 300 },
      })
      if (!res.ok) return null
      const data = (await res.json()) as { product?: Preview }
      return data.product ?? null
    }
    sp.set('handle', handle)
    const res = await fetch(`${MEDUSA_URL}/store/products?${sp}`, { headers, next: { revalidate: 300 } })
    if (!res.ok) return null
    const data = (await res.json()) as { products?: Preview[] }
    return data.products?.[0] ?? null
  } catch {
    return null
  }
}

function priceText(p: Preview): string | null {
  const price = p.variants?.[0]?.calculated_price
  const amount = price?.calculated_amount
  if (typeof amount !== 'number') return null
  const currency = (price?.currency_code || 'usd').toUpperCase()
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount)
  } catch {
    return `$${amount.toFixed(2)}`
  }
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { handle } = await params
  const p = await loadPreview(handle)
  if (!p) return { title: 'Shop' }
  const image = p.images?.[0]?.url || p.thumbnail || undefined
  const price = priceText(p)
  const description =
    (p.description || '').replace(/\s+/g, ' ').trim().slice(0, 160) ||
    `${p.title} from ${SITE_NAME}. See it in your own room before you buy.`
  const title = price ? `${p.title} · ${price}` : p.title
  const path = `/shop/${p.handle || p.id}`
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: 'website',
      url: path,
      title,
      description,
      images: image ? [{ url: image, alt: p.title }] : undefined,
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title,
      description,
      images: image ? [image] : undefined,
    },
  }
}

export default function ProductLayout({ children }: { children: React.ReactNode }) {
  return children
}
