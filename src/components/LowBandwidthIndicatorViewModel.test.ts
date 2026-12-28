/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { BehaviorSubject } from "rxjs";
import { describe, expect, test } from "vitest";

import { constant } from "../state/Behavior";
import { type Layout } from "../state/layout-types";
import { testScope, withTestScheduler } from "../utils/test";
import { createLowBandwidthIndicatorViewModel } from "./LowBandwidthIndicatorViewModel";

describe("LowBandwidthIndicatorViewModel", () => {
  test("is shown while the mode is on, in the desktop picture-in-picture window too", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      const lowBandwidth$ = new BehaviorSubject(false);
      const vm = createLowBandwidthIndicatorViewModel(
        testScope(),
        {
          lowBandwidth$,
          setLowBandwidth: (enabled) => lowBandwidth$.next(enabled),
          layout$: behavior("g--p-g", { g: grid, p: pip }),
        },
        { showControls: true, platform: "desktop" },
      );
      schedule("-yn-y", {
        y: () => lowBandwidth$.next(true),
        n: () => lowBandwidth$.next(false),
      });
      expectObservable(vm.shown$).toBe("nyn-y", { y: true, n: false });
      expectObservable(vm.inline$).toBe("n--y-n", { y: true, n: false });
    });
  });

  test("is not shown in the mobile picture-in-picture window, which has no controls", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      const lowBandwidth$ = new BehaviorSubject(false);
      const vm = createLowBandwidthIndicatorViewModel(
        testScope(),
        {
          lowBandwidth$,
          setLowBandwidth: (enabled) => lowBandwidth$.next(enabled),
          layout$: behavior("g--p-g", { g: grid, p: pip }),
        },
        { showControls: true, platform: "ios" },
      );
      schedule("-y", { y: () => lowBandwidth$.next(true) });
      expectObservable(vm.shown$).toBe("ny-n-y", { y: true, n: false });
    });
  });

  test("turns the mode off with Cancel", () => {
    const lowBandwidth$ = new BehaviorSubject(false);
    const vm = createLowBandwidthIndicatorViewModel(
      testScope(),
      {
        lowBandwidth$,
        setLowBandwidth: (enabled) => lowBandwidth$.next(enabled),
        layout$: constant(grid),
      },
      { showControls: true, platform: "desktop" },
    );
    lowBandwidth$.next(true);

    vm.cancel$.value!();

    expect(lowBandwidth$.value).toBe(false);
    expect(vm.shown$.value).toBe(false);
  });

  test("has no Cancel where the host hides the call's controls", () => {
    const lowBandwidth$ = new BehaviorSubject(false);
    const vm = createLowBandwidthIndicatorViewModel(
      testScope(),
      {
        lowBandwidth$,
        setLowBandwidth: (enabled) => lowBandwidth$.next(enabled),
        layout$: constant(grid),
      },
      { showControls: false, platform: "desktop" },
    );
    lowBandwidth$.next(true);

    expect(vm.shown$.value).toBe(true);
    expect(vm.cancel$.value).toBeUndefined();
  });
});

const grid = { type: "grid" } as Layout;
const pip = { type: "pip" } as Layout;
