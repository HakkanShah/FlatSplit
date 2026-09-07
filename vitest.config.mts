import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
      /*
       * `server-only` throws on import unless the resolver picks its
       * "react-server" condition, which Vitest does not. The package ships a
       * no-op build for exactly that condition -- point at it directly so
       * server modules stay unit-testable without weakening the guard in the
       * real Next build, where the condition is applied.
       */
      "server-only": fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
    /*
     * `lib/ai/__live` calls the real Gemini and Groq endpoints, so it must
     * never run in CI or on a normal `npm test` -- it costs quota, needs keys,
     * and fails offline. Run it deliberately with `npm run check:providers`.
     */
    exclude: ["node_modules/**", ".next/**", "**/__live/**"],
  },
});
