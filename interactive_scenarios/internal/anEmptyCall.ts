/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Scenario } from "./scenario";

/**
 * A call with nobody else in it and nothing scripted, for end-to-end tests
 * that stage their own world through `window.scenario`. Not in
 * `scenarios.md`, so not in the list either: it is reached by its id.
 */
export const anEmptyCall: Scenario = {
  id: "an-empty-call",
  name: "An empty call",
  description: "I am alone in a call. Nothing happens until a test makes it.",
  actions: [],
};
