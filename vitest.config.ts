import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { playwright } from "@vitest/browser-playwright";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";

import { vitePluginsConfig } from "./vite.config.ts";

const dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig((configEnv) =>
  mergeConfig(
    vitePluginsConfig(configEnv),
    defineConfig({
      test: {
        fileParallelism: true,
        projects: [
          {
            extends: true,
            test: {
              name: "unit",
              css: { include: /.+/ },
              setupFiles: ["src/vitest.setup.ts"],
              environment: "jsdom",
              // Node's own localStorage (on by default since Node 25) is
              // unusable without a file to back it and shadows jsdom's.
              // We should be able to remove this once we switch to Vitest 5.
              execArgv: ["--no-experimental-webstorage"],
              include: [
                "src/**/*.test.ts",
                "src/**/*.test.tsx",
                "component/**/*.test.ts",
                "component/**/*.test.tsx",
                "sdk/**/*.test.ts",
                "interactive_scenarios/**/*.test.ts",
                "interactive_scenarios/**/*.test.tsx",
              ],
            },
          },
          {
            plugins: [
              storybookTest({
                // The location of your Storybook config, main.js|ts
                configDir: "./.storybook",
              }),
              ...vitePluginsConfig(configEnv).plugins!,
            ],
            // The stories import the SDK by its package name like the app does
            resolve: vitePluginsConfig(configEnv).resolve,
            test: {
              name: "storybook",
              browser: {
                enabled: true,
                // Make sure to install Playwright
                provider: playwright(),
                headless: true,
                instances: [{ browser: "chromium" }],
              },
            },
          },
        ],
        coverage: {
          reporter: ["html", "json"],
          include: ["src/**/*.{ts,tsx,js,jsx}", "sdk/**/*.ts"],
          exclude: [
            "src/**/*.md",
            "src/**/*.{d,test,stories}.{ts,tsx}",
            "src/utils/test.ts",
            "src/utils/test-viewmodel.ts",
            "src/utils/test-fixtures.ts",
            "sdk/**/*.{d,test}.ts",
            "sdk/**/test.ts",
            "sdk/**/test-fixtures.ts",
            "sdk/dev/**",
            "sdk/dist/**",
            "playwright/**",
          ],
        },
      },
    }),
  ),
);
