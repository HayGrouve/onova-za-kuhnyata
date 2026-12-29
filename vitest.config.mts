import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Same "@/" alias as tsconfig, for lib modules that import through it
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: {
    environment: "edge-runtime",
    server: { deps: { inline: ["convex-test", "convex-helpers"] } },
    include: ["convex/**/*.test.ts", "lib/**/*.test.ts", "{app,components,hooks}/**/*.test.{ts,tsx}"],
  },
});
