import path from "node:path";

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Served at the root of sitechat.urbantrends.dev, so basePath is empty by
  // default. Set it (build time, via NEXT_PUBLIC_BASE_PATH) only to mount the
  // zone under a sub-path — it prefixes both routes and _next assets.
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || undefined,
  // Self-contained server bundle for the Docker image (no node_modules needed
  // at runtime).
  output: "standalone",
  reactStrictMode: true,
  webpack: (config) => {
    // libsodium-wrappers-sumo's ESM entry re-exports a sibling `.mjs` that
    // actually lives in the `libsodium-sumo` package; webpack can't resolve it.
    // The CJS build is a self-contained UMD bundle, so alias the bare specifier
    // to it. `$` makes the alias an exact match (no deep imports affected).
    config.resolve.alias = {
      ...config.resolve.alias,
      "libsodium-wrappers-sumo$": path.resolve(
        process.cwd(),
        "node_modules/libsodium-wrappers-sumo/dist/modules-sumo/libsodium-wrappers.js",
      ),
    };
    return config;
  },
};

export default nextConfig;
