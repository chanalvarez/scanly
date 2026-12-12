/** @type {import('next').NextConfig} */
const withPWA = require("next-pwa")({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
  skipWaiting: true,
  // next-pwa's defaults cache EVERY cross-origin GET, which would store authenticated Supabase
  // responses and serve them after sign-out. Only cache what is safe: static files and page shells.
  // Data (Supabase REST/auth, RSC payloads) always goes to the network; offline data comes from
  // the app's own IndexedDB copy, which is wiped on sign-out.
  runtimeCaching: [
    {
      urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/_next/static/"),
      handler: "CacheFirst",
      options: { cacheName: "scanly-static", expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 } },
    },
    {
      urlPattern: ({ url, sameOrigin }) => sameOrigin && /\.(?:png|jpg|jpeg|svg|ico|webp|woff2?)$/i.test(url.pathname),
      handler: "StaleWhileRevalidate",
      options: { cacheName: "scanly-assets", expiration: { maxEntries: 60 } },
    },
    {
      // App pages (HTML shells without user data). Cleared on sign-out. Redirects aren't cached.
      urlPattern: ({ request, url, sameOrigin }) =>
        sameOrigin && request.mode === "navigate" && !url.pathname.startsWith("/auth/") && url.pathname !== "/login" && url.pathname !== "/register",
      handler: "NetworkFirst",
      options: {
        cacheName: "scanly-pages",
        networkTimeoutSeconds: 4,
        expiration: { maxEntries: 40 },
        cacheableResponse: { statuses: [200] },
      },
    },
  ],
});

const nextConfig = {
  reactStrictMode: true,
};

module.exports = withPWA(nextConfig);
