/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  compress: true,
  images: {
    formats: ["image/avif", "image/webp"],
  },
  experimental: {
    serverComponentsExternalPackages: [
      "pdfkit",
      "fontkit",
      "linebreak",
      "unicode-properties",
      "brotli",
    ],
  },
  async headers() {
    return [
      {
        // Long-lived caching for immutable branding & PWA assets
        source: "/(saitm-crest\\.png|saitm-logo\\.png|icons/.*)",
        headers: [
          { key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" },
        ],
      },
      {
        // Never allow shared/public caching of private authenticated API responses
        source: "/api/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
