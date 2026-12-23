import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server bundle (.next/standalone) so the Docker image ships
  // only what runs, not the whole node_modules tree.
  output: "standalone",

  // There is no page at plain /reservations — booking is per branch, at
  // /reservations/lewisham and /reservations/chingford (and
  // /reservations/thank-you after a booking). Whoever still has the bare old
  // URL — a bookmark, an already-sent campaign, a search result — goes to
  // Locations, where they pick a branch, rather than a 404. Redirects run
  // before pages, so this must stay an exact match or it would swallow those.
  async redirects() {
    return [
      {
        source: "/reservations",
        destination: "/locations",
        permanent: true,
      },
    ];
  },

  async headers() {
    // Next serves public/ with max-age=0, so a returning visitor's browser
    // re-asks the server about every film before it will play one. A day
    // fresh, then stale-while-revalidate: return visits start from cache at
    // once, and a replaced file (same name — the templates fix the names)
    // shows up on the next visit after that.
    const cached = "public, max-age=86400, stale-while-revalidate=604800";

    return [
      // Was in vercel.json, which only Vercel reads — kept here so the
      // headers survive self-hosting.
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self';" },
        ],
      },
      { source: "/videos/:path*", headers: [{ key: "Cache-Control", value: cached }] },
      { source: "/images/:path*", headers: [{ key: "Cache-Control", value: cached }] },
    ];
  },

  images: {
    // Photo names are random per upload, so a resized copy never goes stale:
    // keep each for a month rather than Next's default few hours.
    minimumCacheTTL: 60 * 60 * 24 * 30,
    remotePatterns: [
      {
        protocol: "https",
        // Every uploaded image — menu photos, staff portraits, branch shots,
        // QR codes — comes from Supabase Storage. Wildcarded rather than
        // one project's hostname, since local dev points at its own
        // separate Supabase project (a different subdomain) — hardcoding
        // just production's here silently 500s next/image everywhere a
        // real photo renders in dev.
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
};

export default nextConfig;