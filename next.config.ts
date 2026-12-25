import type { NextConfig } from "next";

const backend = (process.env.BACKEND_URL ?? "http://localhost:8787").replace(/\/$/, "");
if (process.env.VERCEL && !process.env.BACKEND_URL) throw new Error("Set BACKEND_URL to the Render service's address");

const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  // A page seen in the last minute shows at once when someone comes back to it.
  experimental: { staleTimes: { dynamic: 60, static: 300 } },
  turbopack: { root: import.meta.dirname },
  async rewrites() {
    // Straight through to the backend: big PDFs never pass through a function, and cookies stay first-party.
    return {
      beforeFiles: [],
      afterFiles: [
        { source: "/api/:path*", destination: `${backend}/api/:path*` },
        { source: "/files/:path*", destination: `${backend}/files/:path*` },
        { source: "/company/docs/:id", destination: `${backend}/company/docs/:id` },
      ],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "x-frame-options", value: "SAMEORIGIN" },
          { key: "content-security-policy", value: "frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'" },
          { key: "referrer-policy", value: "same-origin" },
          { key: "x-content-type-options", value: "nosniff" },
          { key: "strict-transport-security", value: "max-age=31536000; includeSubDomains" },
          { key: "permissions-policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};
export default config;
