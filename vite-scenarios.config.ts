/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { defineConfig } from "vite";

import { vitePluginsConfig } from "./vite.config.ts";

// Serves and builds `interactive_scenarios`: call views on a mocked backend.
// Development only. It needs no homeserver, SFU or certificate, so it shares
// the app's plugins and nothing else of its config.
export default defineConfig(({ mode }) => {
  const base = vitePluginsConfig({ mode, html: false });
  return {
    ...base,
    root: "interactive_scenarios",
    publicDir: false,
    // After the app (3000), the component (3001), the SDK (3002) and the
    // widget RTC SDK (3003) harnesses, so all of them can run at once
    server: { host: true, port: 3004 },
    preview: { port: 3004 },
    build: {
      outDir: "dist",
      emptyOutDir: true,
      // The entry awaits its translations before rendering
      target: "es2022",
    },
    worker: { format: "es" },
    resolve: {
      alias: {
        ...base.resolve?.alias,
        // matrix-widget-api has its transpiled lib/index.js as its entry point,
        // which Vite for some reason refuses to work with, so we point it to
        // src/index.ts instead
        "matrix-widget-api": "matrix-widget-api/src/index.ts",
      },
      dedupe: [
        "react",
        "react-dom",
        "matrix-js-sdk",
        "react-use-measure",
        // These packages modify the document based on some module-level global
        // state, and don't play nicely with duplicate copies of themselves
        // https://github.com/radix-ui/primitives/issues/1241#issuecomment-1847837850
        "@radix-ui/react-focus-guards",
        "@radix-ui/react-dismissable-layer",
      ],
    },
  };
});
