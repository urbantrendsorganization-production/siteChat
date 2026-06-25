import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// See sdk/vitest.config.ts: libsodium-wrappers' ESM build can't be resolved by
// Vitest's native loader, so alias to the self-contained CJS UMD bundle (by
// absolute path, bypassing the package `exports` map) for tests only. The
// dashboard uses the "sumo" build for crypto_pwhash (Argon2id).
const libsodiumCjs = fileURLToPath(
  new URL(
    "./node_modules/libsodium-wrappers-sumo/dist/modules-sumo/libsodium-wrappers.js",
    import.meta.url,
  ),
);

export default defineConfig({
  resolve: {
    alias: {
      "libsodium-wrappers-sumo": libsodiumCjs,
    },
  },
  test: {
    // Argon2id MODERATE is intentionally slow; give it room.
    testTimeout: 30000,
  },
});
