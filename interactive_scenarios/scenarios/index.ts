/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Scenario } from "../internal/scenario";
import { aCallFillsUp } from "./aCallFillsUp";
import { handsAndReactions } from "./handsAndReactions";
import { someoneSharesTheirScreen } from "./someoneSharesTheirScreen";
import { theConnectionDrops } from "./theConnectionDrops";

/** One per bullet in `scenarios.md`, in its order, one file each. */
export const scenarios: Scenario[] = [
  aCallFillsUp,
  theConnectionDrops,
  someoneSharesTheirScreen,
  handsAndReactions,
];
