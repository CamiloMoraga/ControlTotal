import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  logging: {
    serverFunctions: false,
    incomingRequests: false,
    browserToTerminal: false,
  },
};

export default nextConfig;
