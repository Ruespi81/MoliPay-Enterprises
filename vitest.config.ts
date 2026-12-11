import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests unitarios (funciones puras, mappers, reglas). Separado de vite.config.ts
// para no cargar los plugins de TanStack Start al testear.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    environment: "node",
  },
});
