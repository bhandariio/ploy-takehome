import { defineConfig } from "vitest/config";

const root = new URL("./", import.meta.url).pathname;

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@\//, replacement: root },
      // `server-only` throws outside React Server Components; tests run server code directly.
      { find: /^server-only$/, replacement: `${root}node_modules/server-only/empty.js` },
    ],
  },
  test: {
    environment: "node",
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["**/*.test.ts"],
          exclude: ["**/*.int.test.ts", "**/*.live.test.ts", "node_modules/**", ".next/**"],
        },
      },
      {
        // Needs the local stack: `npx supabase start`.
        extends: true,
        test: {
          name: "integration",
          include: ["**/*.int.test.ts"],
          exclude: ["node_modules/**", ".next/**"],
          globalSetup: ["test/setup/local-supabase.ts"],
          testTimeout: 30_000,
        },
      },
      {
        // Real Loopy, Firecrawl and AI Gateway calls (costs credits). Reads .env.local.
        extends: true,
        test: {
          name: "live",
          include: ["**/*.live.test.ts"],
          exclude: ["node_modules/**", ".next/**"],
          setupFiles: ["test/setup/load-env.ts"],
          testTimeout: 180_000,
        },
      },
    ],
  },
});
