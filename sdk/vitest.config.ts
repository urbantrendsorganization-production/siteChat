import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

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
  resolve: {
    alias: {
      "libsodium-wrappers": libsodiumCjs,
    },
  },
});
