import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";

// src/lib/config.ts falls back to the AWS dev backends, which is right for
// `next dev` and never for customers: a production build or start without these
// variables stops here instead of sending the store, carts and orders to dev.
// Vercel preview deployments may use the fallback (they are test copies).
const BUILD_VARS = ["NEXT_PUBLIC_MEDUSA_URL", "NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY", "NEXT_PUBLIC_MEDUSA_REGION_ID", "PIPELINE_API_URL"];
// NEXT_PUBLIC_* are fixed at build time; only this one is read again at run time.
const START_VARS = ["PIPELINE_API_URL"];

function requireBackendVars(phase: string) {
  const wanted = phase === PHASE_PRODUCTION_BUILD ? BUILD_VARS : phase === PHASE_PRODUCTION_SERVER ? START_VARS : [];
  const missing = wanted.filter((name) => !process.env[name]);
  if (missing.length === 0) return;
  const message = `Missing environment variables: ${missing.join(", ")}. Without them the site would use the AWS dev backends; see .env.example.`;
  if (process.env.VERCEL_ENV !== "preview") throw new Error(message);
  console.warn(`[preview] ${message}`);
}

const nextConfig: NextConfig = {
  // The blog was first built under /community/forum (Claire's branch) and the old
  // marketing site had a /community "coming soon" page; keep those URLs working.
  async redirects() {
    return [
      { source: '/community', destination: '/blog', permanent: true },
      { source: '/community/forum', destination: '/blog', permanent: true },
      { source: '/community/forum/:slug', destination: '/blog/:slug', permanent: true },
    ]
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: 'storage.googleapis.com',
      },
      // Product photos: any https host (the catalog CDN may change) —
      // next/image still resizes them to thumbnails.
      {
        protocol: 'https',
        hostname: '**',
      },
    ],
  },
};

export default function config(phase: string): NextConfig {
  requireBackendVars(phase);
  return nextConfig;
}
