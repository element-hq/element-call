/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, test } from "vitest";

import { withTestScheduler } from "../utils/test";
import {
  createLowBandwidthMode,
  createLowBandwidthSwitchViewModel,
} from "./LowBandwidthMode";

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

  test("its switch reflects the mode and turns it on and off", () => {
    const mode = createLowBandwidthMode();
    const vm = createLowBandwidthSwitchViewModel(mode);
    expect(vm.enabled$.value).toBe(false);

    vm.setEnabled$.value(true);
    expect(mode.enabled$.value).toBe(true);
    expect(vm.enabled$.value).toBe(true);

    vm.setEnabled$.value(false);
    expect(mode.enabled$.value).toBe(false);
  });
});
