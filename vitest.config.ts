import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@meknovia/shared": path.resolve(__dirname, "src/shared/index.ts"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Integration tests share one MongoDB test database; run files serially.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
    env: {
      NODE_ENV: "test",
      MONGODB_DATABASE: "meknovia_test",
      QUEUE_PREFIX: "meknovia-test",
      LOCAL_STORAGE_DIR: "./.test-storage",
      MODERATOR_EMAILS: "moderator@meknovia.test",
      META_API_KEY: "",
      SESSION_SECRET: "test-session-secret-0123456789",
      AI_DEFAULT_PROVIDER: "none",
      // Ensure no real provider is used during tests.
      OPENAI_API_KEY: "",
      ANTHROPIC_API_KEY: "",
      GOOGLE_API_KEY: "",
      AI_PROVIDER_API_KEY: "",
      BEDROCK_API_KEY: "",
      RATE_LIMITS: "off",
      MAIL_TRANSPORT: "memory",
      MOUSER_API_KEY: "",
      PARALLEL_API_KEY: "",
      // Tests derive their own key; never use the encryption key from a real .env.
      ENCRYPTION_KEY: "",
    },
  },
});
