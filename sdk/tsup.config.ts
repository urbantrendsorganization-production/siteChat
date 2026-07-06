import { createRequire } from "node:module";

import { defineConfig } from "tsup";

// libsodium-wrappers' ESM build (`modules-esm/*.mjs`) has a broken internal
// `./libsodium.mjs` import that esbuild can't resolve. The CJS build is
// self-contained, so point the browser bundle at it explicitly. The package's
// `exports` map blocks subpath resolution, so resolve the main entry (which is
// that CJS file) and use it directly.
const require = createRequire(import.meta.url);
const libsodiumCjs = require.resolve("libsodium-wrappers");

// Single source of truth for the SDK version: package.json. Injected into both
// builds so SITECHAT_SDK_VERSION never drifts from what npm publishes.
const { version } = require("./package.json") as { version: string };
const versionDefine = { __SDK_VERSION__: JSON.stringify(version) };

export default defineConfig([
  // Library build: React stays external, consumed by bundler-based sites.
  {
    entry: ["src/index.ts"],
    format: ["esm", "cjs"],
    dts: true,
    sourcemap: true,
    clean: true,
    treeshake: true,
    external: ["react", "react-dom"],
    define: versionDefine,
  },
  // Standalone embed: a single self-contained IIFE that bundles its own React
  // + ReactDOM so a site can drop one <script> tag with no build step. Exposed
  // as window.SiteChat; auto-mounts from the script tag's data-* attributes.
  {
    entry: { sitechat: "src/embed.tsx" },
    format: ["iife"],
    // No `globalName`: embed.tsx assigns `window.SiteChat` itself. Letting
    // esbuild also bind the global would shadow it with a nested namespace.
    platform: "browser",
    dts: false,
    sourcemap: true,
    clean: false,
    minify: true,
    treeshake: true,
    // Emit `sitechat.js` rather than tsup's default `sitechat.global.js`.
    outExtension: () => ({ js: ".js" }),
    // React bundled in (not external) — that's the whole point of this build.
    noExternal: ["react", "react-dom", "libsodium-wrappers"],
    define: { "process.env.NODE_ENV": '"production"', ...versionDefine },
    esbuildOptions(options) {
      options.alias = {
        ...options.alias,
        "libsodium-wrappers": libsodiumCjs,
      };
    },
  },
]);
