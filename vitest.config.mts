import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  // Tests import no CSS, so skip the app's Tailwind PostCSS setup.
  css: { postcss: {} },
  test: { include: ["{lib,hooks,supabase}/**/*.test.ts"] },
});
