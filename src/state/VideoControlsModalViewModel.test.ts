/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { test } from "vitest";

import { withTestScheduler } from "../utils/test";
import { createVideoControlsModalViewModel } from "./VideoControlsModalViewModel";

const yesNo = {
  y: true,
  n: false,
};

test("video controls modal shows and dismisses", () => {
  withTestScheduler(({ scope, hot, schedule, expectObservable }) => {
    const showMarbles = "   -x";
    const dismissMarbles = "--x";
    const openMarbles = "   nyn";

    const vm = createVideoControlsModalViewModel({
      scope,
      show$: hot(showMarbles),
    });

    schedule(dismissMarbles, { x: () => vm.dismiss() });
    expectObservable(vm.open$).toBe(openMarbles, yesNo);
  });
});
