import type { Metadata } from 'next'
import Header from '@/components/Header'
import Footer from '@/components/Footer'

// Fallback for Universal Links (/rooms/...): iPhones with the Philo Homes app
// open these in the app; everyone else lands here. Static, no data fetching,
// never indexed and not listed in the sitemap.
export const metadata: Metadata = {
  title: 'Open in the Philo Homes app',
  description: 'This room or design lives in the Philo Homes iOS app.',
  robots: { index: false, follow: false },
}

export default function RoomLinkFallback() {
  return (
    <div className="min-h-screen bg-[#FAFAFA]" style={{ fontFamily: "'GT America', sans-serif" }}>
      <Header />

      <main className="pt-20">
        <section className="py-24 bg-white border-b border-[#E1E1E1]">
          <div className="max-w-[720px] mx-auto px-6 text-center">
            <h1
              className="text-4xl md:text-6xl text-[#101A2E] mb-6"
              style={{ fontFamily: "'Henry Trial', serif" }}
            >
              Open this in the Philo Homes app
            </h1>
            <p className="text-[#4B4B4B] text-base leading-relaxed">
              This link points to a room or a design in the Philo Homes iOS app. Open it on an
              iPhone with the app installed to view it.
            </p>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  )
}
