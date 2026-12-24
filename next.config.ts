import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page is built ahead of time into out/, and Cloudflare serves those files (cloudflare.config.ts).
  output: "export",
  reactCompiler: true,
};

export default nextConfig;
