/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Subject } from "rxjs";
import { expect, test } from "vitest";

import { withTestScheduler } from "../utils/test";
import { createLowBandwidthIndicatorViewModel } from "./LowBandwidthIndicatorViewModel";

const yesNo = { y: true, n: false };

test("low bandwidth indicator shows, hides, cancels low bandwidth mode, and produces announcements", () => {
  withTestScheduler(({ scope, behavior, schedule, expectObservable }) => {
    const lowBandwidthMarbles = "yny-ny";
    // Should not announce the initial state, only when low bandwidth mode flips
    // from off to on
    const announcementMarbles = "--x--x";
    const cancelMarbles = "      ---x--";

    const lowBandwidth$ = behavior(lowBandwidthMarbles, yesNo);
    const setLowBandwidth$ = new Subject<boolean>();
    const { vm$, announcements$ } = createLowBandwidthIndicatorViewModel({
      scope,
      lowBandwidth$,
      setLowBandwidth: (enabled) => setLowBandwidth$.next(enabled),
    });

    schedule(cancelMarbles, { x: () => vm$.value?.cancel() });

    // Should be shown whenever low bandwidth mode is enabled
    expectObservable(vm$).toBe(lowBandwidthMarbles, {
      y: expect.any(Object),
      n: undefined,
    });
    expectObservable(announcements$).toBe(announcementMarbles, {
      x: "low_bandwidth_mode",
    });
    // Should respond to canceling low bandwidth mode
    expectObservable(setLowBandwidth$).toBe(cancelMarbles, { x: false });
  });
});
