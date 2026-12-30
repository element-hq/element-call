/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { filter, map, type Observable, skip } from "rxjs";

import { type Behavior } from "../state/Behavior";
import { type ObservableScope } from "../state/ObservableScope";

/**
 * A toast indicating that low bandwidth mode is active.
 */
export interface LowBandwidthIndicatorViewModel {
  /**
   * Exit low bandwidth mode.
   */
  cancel: () => void;
}

interface Props {
  scope: ObservableScope;
  lowBandwidth$: Behavior<boolean>;
  setLowBandwidth: (enabled: boolean) => void;
}

export function createLowBandwidthIndicatorViewModel({
  scope,
  lowBandwidth$,
  setLowBandwidth,
}: Props): {
  vm$: Behavior<LowBandwidthIndicatorViewModel | undefined>;
  announcements$: Observable<"low_bandwidth_mode">;
} {
  return {
    vm$: scope.behavior(
      lowBandwidth$.pipe(
        map((enabled) =>
          enabled ? { cancel: () => setLowBandwidth(false) } : undefined,
        ),
      ),
    ),
    announcements$: lowBandwidth$.pipe(
      skip(1), // Do not announce the initial state
      filter((enabled) => enabled),
      map(() => "low_bandwidth_mode"),
    ),
  };
}
