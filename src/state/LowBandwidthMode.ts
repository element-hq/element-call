/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type BehaviorSubject } from "rxjs";

import { constant } from "./Behavior";
import { type ViewModel } from "./ViewModel";

/** The switch in the settings of a call. */
export interface LowBandwidthSwitchSnapshot {
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
}

/**
 * @param lowBandwidth$ Whether the call has given up video to keep audio
 *   flowing on a slow network. Owned by the call, never stored.
 */
export function createLowBandwidthSwitchViewModel(
  lowBandwidth$: BehaviorSubject<boolean>,
): ViewModel<LowBandwidthSwitchSnapshot> {
  return {
    enabled$: lowBandwidth$,
    setEnabled$: constant((enabled) => lowBandwidth$.next(enabled)),
  };
}
