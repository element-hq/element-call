/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { BehaviorSubject } from "rxjs";
import { expect, test } from "vitest";

import { createLowBandwidthSwitchViewModel } from "./LowBandwidthMode";

test("the switch reflects the mode and turns it on and off", () => {
  const lowBandwidth$ = new BehaviorSubject(false);
  const vm = createLowBandwidthSwitchViewModel(lowBandwidth$);
  expect(vm.enabled$.value).toBe(false);

  vm.setEnabled$.value(true);
  expect(lowBandwidth$.value).toBe(true);
  expect(vm.enabled$.value).toBe(true);

  vm.setEnabled$.value(false);
  expect(lowBandwidth$.value).toBe(false);
});
