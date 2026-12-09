import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Email attachments go through a server action (the app caps them at 4 MB in total).
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
};

export default nextConfig;
