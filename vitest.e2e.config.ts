import { defineConfig } from "vitest/config";
import base from "./vitest.config.js";

/**
 * Browser end-to-end tests. Requires `npm run build` first and a local Chrome.
 * Defined in full (not mergeConfig) so `include` replaces the unit/integration
 * patterns instead of being concatenated with them.
 */
export default defineConfig({
  resolve: base.resolve,
  test: {
    include: ["tests/e2e/**/*.e2e.ts"],
    environment: "node",
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 120_000,
    env: {
      ...base.test?.env,
      MONGODB_DATABASE: "meknovia_e2e",
      QUEUE_PREFIX: "meknovia-e2e",
      LOCAL_STORAGE_DIR: "./.e2e-storage",
      MODERATOR_EMAILS: "moderator@meknovia.test",
      // The voice test points a provider at a local stub server.
      ALLOW_PRIVATE_PROVIDER_URLS: "true",
    },
  },
});
