/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { BehaviorSubject } from "rxjs";

import { type Behavior, constant } from "./Behavior";
import { type ViewModel } from "./ViewModel";

/**
 * Whether the call has given up video to keep audio flowing on a slow
 * network. Lasts for one call: never stored.
 */
export interface LowBandwidthMode {
  enabled$: Behavior<boolean>;
  /** The one way in and out, for the switch and the indicator alike. */
  setEnabled(enabled: boolean): void;
  /** Back to off, for a new call. */
  reset(): void;
}

export function createLowBandwidthMode(): LowBandwidthMode {
  const enabled$ = new BehaviorSubject(false);
  return {
    enabled$,
    setEnabled: (enabled): void => enabled$.next(enabled),
    reset: (): void => enabled$.next(false),
  };
}

/** The switch in the settings of a call. */
export interface LowBandwidthSwitchSnapshot {
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
}

export function createLowBandwidthSwitchViewModel(
  lowBandwidthMode: LowBandwidthMode,
): ViewModel<LowBandwidthSwitchSnapshot> {
  return {
    enabled$: lowBandwidthMode.enabled$,
    setEnabled$: constant(lowBandwidthMode.setEnabled),
  };
}
