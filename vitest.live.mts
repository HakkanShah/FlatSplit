import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/**
 * The live provider check.
 *
 * Standalone rather than a `mergeConfig` of the default config: merging keeps
 * the base `include` and `exclude`, so it quietly ran the entire suite instead
 * of just these two tests.
 *
 * These call the real Gemini and Groq APIs. They answer the one question
 * fixtures cannot -- does the model this code names still exist on this
 * account, and does it still emit a tool call the schema accepts?
 *
 * Not hypothetical: Groq retired `llama-3.3-70b-versatile`, and the fallback
 * silently 404'd. That would only have surfaced when Gemini hit its rate limit
 * and the fallback was the thing standing between a user and a lost entry.
 *
 *   npm run check:providers
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
      "server-only": fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["lib/ai/__live/**/*.test.ts"],
    exclude: ["node_modules/**", ".next/**"],
    testTimeout: 90_000,
  },
});
