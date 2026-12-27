import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: { TOKEN_SECRET: "test-token-secret", ADMIN_TOKEN: "test-admin-token", TEST_MIGRATIONS: migrations, EXPORT_ENABLED: "1" },
        },
      }),
    ],
    test: { setupFiles: ["./test/setup.ts"], testTimeout: 60_000, hookTimeout: 60_000 },
  };
});
