import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  compress: true,
  // The rn-devtool-bridge receiver runs a WebSocket server; keep `ws` as a plain Node dependency.
  serverExternalPackages: ["ws"],
  // No next/image in the dashboard; lets the packaged build drop sharp (~45 MB of native binaries).
  images: { unoptimized: true },
};

export default nextConfig;
