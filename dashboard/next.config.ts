import path from "node:path";

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The dashboard is served under urbantrends.dev/tools/sitechat/ in prod, as a
  // separate Next zone the main site rewrites to. basePath (set at build time
  // via NEXT_PUBLIC_BASE_PATH=/tools/sitechat) prefixes both routes and _next
  // assets, so the site's `/tools/sitechat/:path*` rewrite forwards everything.
  // Local dev leaves it unset and serves at the root.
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
