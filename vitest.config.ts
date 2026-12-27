import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": import.meta.dirname } },
  test: { env: { PGLITE_DIR: "memory://" }, testTimeout: 20_000, hookTimeout: 60_000 },
});
