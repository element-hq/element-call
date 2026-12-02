/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, test } from "vitest";

import { createLowBandwidthIndicatorViewModel } from "./LowBandwidthIndicatorViewModel";
import { createLowBandwidthMode } from "../state/LowBandwidthMode";
import { constant } from "../state/Behavior";
import { type Layout } from "../state/layout-types";
import { testScope, withTestScheduler } from "../utils/test";

describe("LowBandwidthIndicatorViewModel", () => {
  test("is shown while the mode is on, except in the picture-in-picture window", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      const mode = createLowBandwidthMode(testScope());
      const vm = createLowBandwidthIndicatorViewModel(
        testScope(),
        mode,
        behavior("g--p-g", { g: grid, p: pip }),
        { showControls: true },
      );
      schedule("-yn-y", {
        y: () => mode.setEnabled(true),
        n: () => mode.setEnabled(false),
      });
      expectObservable(vm.shown$).toBe("nyn--y", { y: true, n: false });
    });
  });

  test("turns the mode off with Cancel", () => {
    const mode = createLowBandwidthMode(testScope());
    const vm = createLowBandwidthIndicatorViewModel(
      testScope(),
      mode,
      constant(grid),
      { showControls: true },
    );
    mode.setEnabled(true);

    vm.cancel$.value!();

    expect(mode.enabled$.value).toBe(false);
    expect(vm.shown$.value).toBe(false);
  });

  test("has no Cancel where the host hides the call's controls", () => {
    const mode = createLowBandwidthMode(testScope());
    const vm = createLowBandwidthIndicatorViewModel(
      testScope(),
      mode,
      constant(grid),
      { showControls: false },
    );
    mode.setEnabled(true);

    expect(vm.shown$.value).toBe(true);
    expect(vm.cancel$.value).toBeUndefined();
  });
});

const grid = { type: "grid" } as Layout;
const pip = { type: "pip" } as Layout;
