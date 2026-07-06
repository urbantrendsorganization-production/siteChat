import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// Same source of truth as the tsup build: package.json. Keeps the version the
// tests see aligned with what ships.
const { version } = createRequire(import.meta.url)("./package.json") as {
  version: string;
};

// libsodium-wrappers' ESM build imports a sibling `libsodium.mjs` that lives in
// the separate `libsodium` package; bundlers resolve this but Vitest's native
// ESM loader does not. The CJS build is a self-contained UMD bundle, so we
// alias to it (by absolute path, to bypass the package `exports` map) for tests
// only. The shipped SDK still bundles the ESM entry via tsup.
const libsodiumCjs = fileURLToPath(
  new URL(
    "./node_modules/libsodium-wrappers/dist/modules/libsodium-wrappers.js",
    import.meta.url,
  ),
);

export default defineConfig({
  // Mirror tsup's build-time define so `SITECHAT_SDK_VERSION` resolves under test.
  define: {
    __SDK_VERSION__: JSON.stringify(version),
  },
  resolve: {
    alias: {
      "libsodium-wrappers": libsodiumCjs,
    },
  },
});
