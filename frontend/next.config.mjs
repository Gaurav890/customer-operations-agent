/** @type {import('next').NextConfig} */
const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";

const nextConfig = {
  async rewrites() {
    return [
      // Proxy all Flask API calls through Next.js (avoids browser CORS entirely)
      {
        source: "/api/samples/:path*",
        destination: `${API_BASE}/api/samples/:path*`,
      },
      {
        source: "/api/style-preview",
        destination: `${API_BASE}/api/style-preview`,
      },
      {
        source: "/api/onboarding/:path*",
        destination: `${API_BASE}/api/onboarding/:path*`,
      },
      {
        source: "/api/history/:path*",
        destination: `${API_BASE}/api/history/:path*`,
      },
      {
        source: "/api/pm/:path*",
        destination: `${API_BASE}/api/pm/:path*`,
      },
      {
        source: "/api/drafts/:path*",
        destination: `${API_BASE}/api/drafts/:path*`,
      },
      {
        source: "/api/tasks/:path*",
        destination: `${API_BASE}/api/tasks/:path*`,
      },
      {
        source: "/api/tasks",
        destination: `${API_BASE}/api/tasks`,
      },
      {
        source: "/api/escalation",
        destination: `${API_BASE}/api/escalation`,
      },
      {
        source: "/api/reports/:path*",
        destination: `${API_BASE}/api/reports/:path*`,
      },
      // Multi-tenant additions
      {
        source: "/api/admin/:path*",
        destination: `${API_BASE}/api/admin/:path*`,
      },
      // Per-PM BYOK settings
      {
        source: "/api/settings/:path*",
        destination: `${API_BASE}/api/settings/:path*`,
      },
      // Specific routes only — leave /api/auth/google and /api/auth/callback/*
      // as Next.js handlers so they can read/write cookies on the same domain.
      {
        source: "/api/auth/me",
        destination: `${API_BASE}/api/auth/me`,
      },
    ];
  },
};

export default nextConfig;
