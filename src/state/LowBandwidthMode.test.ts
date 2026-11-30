/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, test } from "vitest";

import { withTestScheduler } from "../utils/test";
import { createLowBandwidthMode } from "./LowBandwidthMode";

describe("LowBandwidthMode", () => {
  test("starts off, and is turned on and off and reset without developer mode", () => {
    withTestScheduler(({ schedule, expectObservable }) => {
      const mode = createLowBandwidthMode();
      schedule("-ab-ar", {
        a: () => mode.setEnabled(true),
        b: () => mode.setEnabled(false),
        r: () => mode.reset(),
      });
      expectObservable(mode.enabled$).toBe("nyn-yn", { y: true, n: false });
    });
  });
});
