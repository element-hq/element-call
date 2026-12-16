/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// What a host of a call view brings: Compound's stylesheet, tokens and fonts
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/inconsolata/400.css";
import "@vector-im/compound-design-tokens/assets/web/css/compound-design-tokens.css";
import "@vector-im/compound-web/dist/style.css";

import { initializeElementCall } from "../component/index";
import { InteractiveScenarios } from "./index";
import "./page.css";

// Translations and configuration, as a component host sets them up. No
// config: a scenario's backend stands in for everything one would point at.
await initializeElementCall({});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <InteractiveScenarios />
  </StrictMode>,
);
