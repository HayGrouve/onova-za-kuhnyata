import type { NextConfig } from "next";
import { legalRedirects } from "./lib/legal";

const securityHeaders = [
  // Nobody may show the app inside their own page
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    // Used here: recipe photos, voice control and the screen staying on in
    // cook mode, copying a link. Sharing one ("web-share") is allowed to our own
    // pages without being named, and Chrome on some systems warns about the name.
    value: [
      ...["camera", "microphone", "screen-wake-lock", "clipboard-write"].map((name) => `${name}=(self)`),
      ...["geolocation", "payment", "usb", "serial", "hid", "midi", "display-capture"].map((name) => `${name}=()`),
    ].join(", "),
  },
];

const nextConfig: NextConfig = {
  // `next dev` would otherwise write AGENTS.md and CLAUDE.md into the repo
  agentRules: false,
  redirects: async () => legalRedirects,
  headers: async () => [
    { source: "/:path*", headers: securityHeaders },
    // The offline worker must be able to change with every deployment
    { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
  ],
  env: {
    // Names the offline worker's cache; see components/offline/OfflineSync.tsx
    NEXT_PUBLIC_BUILD_ID:
      process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_GIT_COMMIT_SHA || `local-${Date.now()}`,
  },
  images: {
    // Photos from a Convex backend on this machine can't go through the optimizer
    unoptimized: /\/\/(127\.0\.0\.1|localhost)/.test(process.env.NEXT_PUBLIC_CONVEX_URL ?? ""),
    // Every size of every photo counts towards Vercel's quota, so keep few.
    // 828 is also asked for by lib/og-photo.ts.
    deviceSizes: [640, 828, 1200, 1920],
    imageSizes: [128, 256, 384],
    // 31 days: a recipe photo's address never gets another photo
    minimumCacheTTL: 2678400,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "descriptive-snail-667.convex.cloud",
      },
      {
        protocol: "https",
        hostname: "hearty-kookabura-538.convex.cloud",
      },
      {
        protocol: "https",
        hostname: "img.clerk.com",
      },
    ],
  },
};

export default nextConfig;
