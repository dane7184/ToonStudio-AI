import type { NextConfig } from "next";

// ToonStudio is a local, client-rendered tool: there is no server data to
// cache, so Cache Components / Partial Prefetching are left off.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
