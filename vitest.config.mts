import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  // Tests import no CSS, so skip the app's Tailwind PostCSS setup.
  css: { postcss: {} },
  // tsconfig keeps JSX for Next to compile, so tell Vitest how to compile it.
  esbuild: { jsx: "automatic" },
  test: { include: ["{components,hooks,lib,supabase}/**/*.test.{ts,tsx}"] },
});
