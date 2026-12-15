/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { combineLatest, map } from "rxjs";

import type { platform as currentPlatform } from "../Platform";
import { constant } from "../state/Behavior";
import { type CallViewModel } from "../state/CallViewModel/CallViewModel";
import { type ObservableScope } from "../state/ObservableScope";
import { type ViewModel } from "../state/ViewModel";
import { type LowBandwidthIndicatorSnapshot } from "./LowBandwidthIndicator";

/**
 * Creates the ViewModel for the Low bandwidth mode indicator.
 *
 * @param scope - ObservableScope that bounds the lifetime of derived behaviors.
 * @param callModel - The CallViewModel, or the part of it read here: its Low
 *   bandwidth mode, which Cancel turns off, and its layout.
 * @param options - `showControls`: whether the call controls are shown, Cancel
 *   among them. `platform`: mobile's picture-in-picture window shows no
 *   controls, so it shows no indicator either.
 */
export function createLowBandwidthIndicatorViewModel(
  scope: ObservableScope,
  vm: Pick<CallViewModel, "lowBandwidth$" | "setLowBandwidth" | "layout$">,
  {
    showControls,
    platform,
  }: { showControls: boolean; platform: typeof currentPlatform },
): ViewModel<LowBandwidthIndicatorSnapshot> {
  return {
    shown$: scope.behavior(
      combineLatest(
        [vm.lowBandwidth$, vm.layout$],
        (enabled, layout) =>
          enabled && (layout.type !== "pip" || platform === "desktop"),
      ),
    ),
    inline$: scope.behavior(vm.layout$.pipe(map((l) => l.type === "pip"))),
    cancel$: constant(
      showControls ? (): void => vm.setLowBandwidth(false) : undefined,
    ),
  };
}
