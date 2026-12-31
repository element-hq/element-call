/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type ObservableScope,
  type CombinedConnectionQuality,
} from "@element-hq/matrixrtc-sdk";
import { BehaviorSubject } from "rxjs";
import { afterEach, describe, expect, test, vi } from "vitest";

import { poorConnectionHint } from "../settings";
import { type Behavior, constant } from "../state/Behavior";
import { testScope, withTestScheduler } from "../utils/test";
import { createPoorConnectionHintViewModel } from "./PoorConnectionHintViewModel";

describe("PoorConnectionHintViewModel", () => {
  afterEach(() => poorConnectionHint.setValue(poorConnectionHint.defaultValue));

  test("shows the pill on the first Poor or Lost, with no wait of its own", () => {
    withTestScheduler(({ scope, behavior, expectObservable }) => {
      const { vm$ } = createVm({
        scope,
        allConnectionsQuality$: behavior("wg-p", qualities),
      });
      expectObservable(vm$).toBe("n--y", shownHidden);
    });
    withTestScheduler(({ scope, behavior, expectObservable }) => {
      const { vm$ } = createVm({
        scope,
        allConnectionsQuality$: behavior("e-l", qualities),
      });
      expectObservable(vm$).toBe("n-y", shownHidden);
    });
  });

  test("keeps the pill for 10 s, then takes it on a better rating at once", () => {
    withTestScheduler(({ scope, behavior, expectObservable }) => {
      // Good within the 10 s: the pill goes when they are up
      const { vm$ } = createVm({
        scope,
        allConnectionsQuality$: behavior("pg", qualities),
      });
      expectObservable(vm$).toBe("y 9999ms n", shownHidden);
    });
    withTestScheduler(({ scope, behavior, expectObservable }) => {
      // Good after the 10 s: the pill goes with it
      const { vm$ } = createVm({
        scope,
        allConnectionsQuality$: behavior("p 10s g", qualities),
      });
      expectObservable(vm$).toBe("y 10s n", shownHidden);
    });
  });

  test("stays up without a gap when the rating turns poor again within the 10 s", () => {
    withTestScheduler(({ scope, behavior, expectObservable }) => {
      const { vm$ } = createVm({
        scope,
        allConnectionsQuality$: behavior("pgl 10s e", qualities),
      });
      expectObservable(vm$).toBe("y 10002ms n", shownHidden);
    });
  });

  test("stays up while the panel is open, and goes once it is closed", () => {
    withTestScheduler(({ scope, behavior, schedule, expectObservable }) => {
      const { vm$ } = createVm({
        scope,
        allConnectionsQuality$: behavior("pg", qualities),
      });
      schedule("-o 14998ms c", {
        o: () => vm$.value?.setPanelOpen(true),
        c: () => vm$.value?.setPanelOpen(false),
      });
      expectObservable(vm$).toBe("y 14999ms n", shownHidden);
      expectObservable(vm$.value!.panelOpen$).toBe("ny 14998ms (nn)", yesNo);
    });
  });

  test("takes the pill at once while a connection is down, within the 10 s too", () => {
    withTestScheduler(({ scope, behavior, expectObservable }) => {
      const { vm$ } = createVm({
        scope,
        allConnectionsQuality$: behavior("p-w-p", qualities),
      });
      expectObservable(vm$).toBe("y-n-y", shownHidden);
    });
  });

  test("announces each time the connection turns poor", () => {
    withTestScheduler(({ scope, behavior, expectObservable }) => {
      const { announcements$ } = createVm({
        scope,
        allConnectionsQuality$: behavior("gp 10s g-l", qualities),
      });
      expectObservable(announcements$).toBe("-x 10s --x", {
        x: "poor_connection",
      });
    });
  });

  test("does not announce the pill again after a reconnect that finds it still poor", () => {
    withTestScheduler(({ scope, behavior, expectObservable }) => {
      const { vm$, announcements$ } = createVm({
        scope,
        allConnectionsQuality$: behavior("p-w-p-w-g-p", qualities),
      });
      expectObservable(vm$).toBe("y-n-y-n---y", shownHidden);
      // After a reconnect that finds it better, poor again is news
      expectObservable(announcements$).toBe("----------x", {
        x: "poor_connection",
      });
    });
  });

  test("does not announce initial state", () => {
    withTestScheduler(({ scope, behavior, expectObservable }) => {
      const { announcements$ } = createVm({
        scope,
        allConnectionsQuality$: behavior("p", qualities),
      });
      expectObservable(announcements$).toBe("-");
    });
  });

  test("comes back any number of times", () => {
    withTestScheduler(({ scope, behavior, expectObservable }) => {
      const { vm$ } = createVm({
        scope,
        allConnectionsQuality$: behavior("p 10s g-p 10s g-l", qualities),
      });
      expectObservable(vm$).toBe("y 10s n-y 10s n-y", shownHidden);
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
      withTestScheduler(({ scope, behavior, schedule, expectObservable }) => {
        const { vm$ } = createVm({
          scope,
          allConnectionsQuality$: behavior("p", qualities),
          lowBandwidth$: behavior(lowBandwidth, yesNo),
          groupCall$: behavior(groupCall, yesNo),
        });
        schedule("-o", { o: () => vm$.value?.setPanelOpen(true) });
        schedule(enabled, {
          y: () => poorConnectionHint.setValue(true),
          n: () => poorConnectionHint.setValue(false),
        });
        expectObservable(vm$).toBe("y-n", shownHidden);
        expectObservable(vm$.value!.panelOpen$).toBe("nyn", yesNo);
      });
    },
  );

  test("shows the pill at once when allowed again while the connection is poor", () => {
    withTestScheduler(({ scope, behavior, expectObservable }) => {
      const { vm$ } = createVm({
        scope,
        allConnectionsQuality$: behavior("p", qualities),
        lowBandwidth$: behavior("y-n", yesNo),
      });
      expectObservable(vm$).toBe("n-y", shownHidden);
    });
  });

  test("turns Low bandwidth mode on only from the panel's button", () => {
    const lowBandwidth$ = new BehaviorSubject(false);
    const setLowBandwidth = vi.fn((enabled: boolean) =>
      lowBandwidth$.next(enabled),
    );
    const { vm$ } = createVm({
      scope: testScope(),
      allConnectionsQuality$: new BehaviorSubject<CombinedConnectionQuality>(
        "poor",
      ),
      lowBandwidth$,
      setLowBandwidth,
    });
    vm$.value!.setPanelOpen(true);
    expect(setLowBandwidth).not.toHaveBeenCalled();

    vm$.value!.turnOnLowBandwidth();

    expect(setLowBandwidth).toHaveBeenCalledExactlyOnceWith(true);
    expect(vm$.value).toBe(undefined);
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
const shownHidden = { y: expect.any(Object), n: undefined };

function createVm({
  scope,
  allConnectionsQuality$,
  lowBandwidth$ = constant(false),
  setLowBandwidth = (): void => {},
  groupCall$ = constant(true),
}: {
  scope: ObservableScope;
  allConnectionsQuality$: Behavior<CombinedConnectionQuality>;
  lowBandwidth$?: Behavior<boolean>;
  setLowBandwidth?: (enabled: boolean) => void;
  groupCall$?: Behavior<boolean>;
}): ReturnType<typeof createPoorConnectionHintViewModel> {
  return createPoorConnectionHintViewModel({
    scope,
    allConnectionsQuality$,
    lowBandwidth$,
    setLowBandwidth,
    groupCall$,
  });
}
