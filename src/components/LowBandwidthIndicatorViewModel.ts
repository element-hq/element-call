/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { combineLatest } from "rxjs";

import { type Behavior, constant } from "../state/Behavior";
import { type Layout } from "../state/layout-types";
import { type LowBandwidthMode } from "../state/LowBandwidthMode";
import { type ObservableScope } from "../state/ObservableScope";
import { type ViewModel } from "../state/ViewModel";
import { type LowBandwidthIndicatorSnapshot } from "./LowBandwidthIndicator";

/**
 * Creates the ViewModel for the Low bandwidth mode indicator.
 *
 * @param scope - ObservableScope that bounds the lifetime of derived behaviors.
 * @param lowBandwidthMode - The call's low bandwidth mode, which Cancel turns off.
 * @param layout$ - The call's layout: there is no room for the indicator in
 *   the picture-in-picture window.
 * @param options - `showControls`: whether the call controls are shown, Cancel
 *   among them.
 */
export function createLowBandwidthIndicatorViewModel(
  scope: ObservableScope,
  lowBandwidthMode: LowBandwidthMode,
  layout$: Behavior<Layout>,
  { showControls }: { showControls: boolean },
): ViewModel<LowBandwidthIndicatorSnapshot> {
  return {
    shown$: scope.behavior(
      combineLatest(
        [lowBandwidthMode.enabled$, layout$],
        (enabled, layout) => enabled && layout.type !== "pip",
      ),
    ),
    cancel$: constant(
      showControls ? (): void => lowBandwidthMode.setEnabled(false) : undefined,
    ),
  };
}
