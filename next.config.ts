import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Public pages' fallback tab icon: the live tournament's (see app/api/favicon).
  async rewrites() {
    return [{ source: "/favicon.ico", destination: "/api/favicon" }];
  },
};

export default nextConfig;
