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
    exclude: ["node_modules/**", ".next/**"],
  },
});
