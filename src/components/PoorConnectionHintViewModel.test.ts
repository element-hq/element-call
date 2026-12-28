/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type CombinedConnectionQuality } from "@element-hq/matrixrtc-sdk";
import { BehaviorSubject } from "rxjs";
import { describe, expect, test, vi } from "vitest";

import { type Behavior, constant } from "../state/Behavior";
import { type Layout } from "../state/layout-types";
import { testScope, withTestScheduler } from "../utils/test";
import { createPoorConnectionHintViewModel } from "./PoorConnectionHintViewModel";

describe("PoorConnectionHintViewModel", () => {
  test("shows the pill on the first Poor or Lost, with no wait of its own", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      const vm = createVm({
        allConnectionsQuality$: behavior("wg-p", qualities),
      });
      expectObservable(vm.shown$).toBe("n--y", yesNo);
    });
    withTestScheduler(({ behavior, expectObservable }) => {
      const vm = createVm({
        allConnectionsQuality$: behavior("e-l", qualities),
      });
      expectObservable(vm.shown$).toBe("n-y", yesNo);
    });
  });

  test("keeps the pill for 10 s, then takes it on a better rating at once", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      // Good within the 10 s: the pill goes when they are up
      const vm = createVm({
        allConnectionsQuality$: behavior("pg", qualities),
      });
      expectObservable(vm.shown$).toBe("y 9999ms n", yesNo);
    });
    withTestScheduler(({ behavior, expectObservable }) => {
      // Good after the 10 s: the pill goes with it
      const vm = createVm({
        allConnectionsQuality$: behavior("p 10s g", qualities),
      });
      expectObservable(vm.shown$).toBe("y 10s n", yesNo);
    });
  });

  test("stays up without a gap when the rating turns poor again within the 10 s", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      const vm = createVm({
        allConnectionsQuality$: behavior("pgl 10s e", qualities),
      });
      expectObservable(vm.shown$).toBe("y 10002ms n", yesNo);
    });
  });

  test("stays up while the panel is open, and goes once it is closed", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      const vm = createVm({
        allConnectionsQuality$: behavior("pg", qualities),
      });
      schedule("-o 14998ms c", {
        o: () => vm.setPanelOpen$.value(true),
        c: () => vm.setPanelOpen$.value(false),
      });
      expectObservable(vm.shown$).toBe("y 14999ms n", yesNo);
      expectObservable(vm.panelOpen$).toBe("ny 14998ms n", yesNo);
    });
  });

  test("takes the pill at once while a connection is down, within the 10 s too", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      const vm = createVm({
        allConnectionsQuality$: behavior("p-w-p", qualities),
      });
      expectObservable(vm.shown$).toBe("y-n-y", yesNo);
    });
  });

  test("announces each time the connection turns poor", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      const vm = createVm({
        allConnectionsQuality$: behavior("gp 10s g-l", qualities),
      });
      expectObservable(vm.announcements$).toBe("ab 10s --c", counts);
    });
  });

  test("does not announce the pill again after a reconnect that finds it still poor", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      const vm = createVm({
        allConnectionsQuality$: behavior("p-w-p-w-g-p", qualities),
      });
      expectObservable(vm.shown$).toBe("y-n-y-n---y", yesNo);
      // After a reconnect that finds it better, poor again is news
      expectObservable(vm.announcements$).toBe("b---------c", counts);
    });
  });

  test("does not announce the pill again when a layout gives it back", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      const vm = createVm({
        allConnectionsQuality$: behavior("p", qualities),
        layout$: behavior("g-i-g", layouts),
      });
      expectObservable(vm.shown$).toBe("y-n-y", yesNo);
      expectObservable(vm.announcements$).toBe("b", counts);
    });
  });

  test("comes back any number of times", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      const vm = createVm({
        allConnectionsQuality$: behavior("p 10s g-p 10s g-l", qualities),
      });
      expectObservable(vm.shown$).toBe("y 10s n-y 10s n-y", yesNo);
    });
  });

  test.each<
    [string, { lowBandwidth?: string; groupCall?: string; enabled?: string }]
  >([
    ["Low bandwidth mode turns on", { lowBandwidth: "n-y" }],
    ["the call is down to two people", { groupCall: "y-n" }],
    ["the user turns the hint off", { enabled: "y-n" }],
  ])(
    "takes the pill and closes the panel at once when %s",
    (_, { lowBandwidth = "n", groupCall = "y", enabled = "y" }) => {
      withTestScheduler(({ behavior, schedule, expectObservable }) => {
        const vm = createVm({
          allConnectionsQuality$: behavior("p", qualities),
          lowBandwidth$: behavior(lowBandwidth, yesNo),
          groupCall$: behavior(groupCall, yesNo),
          enabled$: behavior(enabled, yesNo),
        });
        schedule("-o", { o: () => vm.setPanelOpen$.value(true) });
        expectObservable(vm.shown$).toBe("y-n", yesNo);
        expectObservable(vm.panelOpen$).toBe("nyn", yesNo);
      });
    },
  );

  test("shows the pill at once when allowed again while the connection is poor", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      const vm = createVm({
        allConnectionsQuality$: behavior("p", qualities),
        lowBandwidth$: behavior("y-n", yesNo),
      });
      expectObservable(vm.shown$).toBe("n-y", yesNo);
    });
  });

  test("never shows the pill where the host hides the call's controls", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      const vm = createVm({
        allConnectionsQuality$: behavior("gp", qualities),
        showControls: false,
      });
      expectObservable(vm.shown$).toBe("n", yesNo);
    });
  });

  test("hides the pill in the layouts that give the window to one tile, and keeps counting the 10 s", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      // Picture-in-picture from 2 ms to 20 s: the connection recovered meanwhile
      const vm = createVm({
        allConnectionsQuality$: behavior("p 5s g", qualities),
        layout$: behavior("g-i 20s g", layouts),
      });
      expectObservable(vm.shown$).toBe("y-n", yesNo);
    });
    withTestScheduler(({ behavior, expectObservable }) => {
      const vm = createVm({
        allConnectionsQuality$: behavior("p", qualities),
        layout$: behavior("x", layouts),
        edgeToEdge$: behavior("n-y-n", yesNo),
      });
      expectObservable(vm.shown$).toBe("y-n-y", yesNo);
    });
  });

  test("closes the panel when the pill leaves the screen", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      const vm = createVm({
        allConnectionsQuality$: behavior("p", qualities),
        layout$: behavior("g-i-g", layouts),
      });
      schedule("-o", { o: () => vm.setPanelOpen$.value(true) });
      expectObservable(vm.panelOpen$).toBe("nyn", yesNo);
      expectObservable(vm.shown$).toBe("y-n-y", yesNo);
    });
  });

  test("turns Low bandwidth mode on only from the panel's button", () => {
    const lowBandwidth$ = new BehaviorSubject(false);
    const setLowBandwidth = vi.fn((enabled: boolean) =>
      lowBandwidth$.next(enabled),
    );
    const vm = createVm({
      allConnectionsQuality$: new BehaviorSubject<CombinedConnectionQuality>(
        "poor",
      ),
      lowBandwidth$,
      setLowBandwidth,
    });
    vm.setPanelOpen$.value(true);
    expect(setLowBandwidth).not.toHaveBeenCalled();

    vm.turnOnLowBandwidth$.value();

    expect(setLowBandwidth).toHaveBeenCalledExactlyOnceWith(true);
    expect(vm.shown$.value).toBe(false);
    expect(vm.panelOpen$.value).toBe(false);
  });
});

const qualities: Record<string, CombinedConnectionQuality> = {
  w: "pending",
  e: "excellent",
  g: "good",
  p: "poor",
  l: "lost",
};
const yesNo = { y: true, n: false };
const counts = { a: 0, b: 1, c: 2 };
const layouts: Record<string, Layout> = {
  g: { type: "grid" } as Layout,
  i: { type: "pip" } as Layout,
  x: { type: "spotlight-expanded" } as Layout,
};

function createVm({
  allConnectionsQuality$,
  lowBandwidth$ = constant(false),
  setLowBandwidth = (): void => {},
  groupCall$ = constant(true),
  enabled$ = constant(true),
  layout$ = constant(layouts.g),
  edgeToEdge$ = constant(false),
  showControls = true,
}: {
  allConnectionsQuality$: Behavior<CombinedConnectionQuality>;
  lowBandwidth$?: Behavior<boolean>;
  setLowBandwidth?: (enabled: boolean) => void;
  groupCall$?: Behavior<boolean>;
  enabled$?: Behavior<boolean>;
  layout$?: Behavior<Layout>;
  edgeToEdge$?: Behavior<boolean>;
  showControls?: boolean;
}): ReturnType<typeof createPoorConnectionHintViewModel> {
  return createPoorConnectionHintViewModel(
    testScope(),
    {
      allConnectionsQuality$,
      lowBandwidth$,
      setLowBandwidth,
      groupCall$,
      layout$,
      edgeToEdge$,
    },
    enabled$,
    { showControls },
  );
}
