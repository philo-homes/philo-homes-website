// Apple App Site Association for iOS Universal Links.
// Served at https://philo.homes/.well-known/apple-app-site-association
// (no extension, no redirect, Content-Type: application/json).
// Team ID 2A32268RQ8; prod and dev bundle IDs of the Philo Homes app.

export const dynamic = 'force-static'

const AASA = {
  applinks: {
    details: [
      {
        appIDs: ['2A32268RQ8.com.philo.homes.mobile', '2A32268RQ8.com.philo.homes.mobile.dev'],
        components: [{ '/': '/rooms/*', comment: 'A room or a design in the app' }],
      },
    ],
  },
}

export function GET() {
  return new Response(JSON.stringify(AASA), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=3600',
    },
  })
}
