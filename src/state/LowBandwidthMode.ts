/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { BehaviorSubject, filter, NEVER, switchMap } from "rxjs";

import { type Behavior, constant } from "./Behavior";
import { type MuteStates } from "./MuteStates";
import { type ObservableScope } from "./ObservableScope";
import { type ViewModel } from "./ViewModel";

/**
 * Whether the call has given up video to keep audio flowing on a slow
 * network. Lasts for one call: never stored.
 */
export interface LowBandwidthMode {
  enabled$: Behavior<boolean>;
  /** The one way in and out, for the switch and the indicator alike. */
  setEnabled(enabled: boolean): void;
  /** Back to off, forgetting the camera to restore, for a new call. */
  reset(): void;
  /** The current mute states, which can be rebuilt. */
  bind(muteStates: MuteStates): void;
}

export function createLowBandwidthMode(
  scope: ObservableScope,
): LowBandwidthMode {
  const enabled$ = new BehaviorSubject(false);
  const muteStates$ = new BehaviorSubject<MuteStates | null>(null);
  let cameraToRestore = false;

  muteStates$
    .pipe(
      switchMap((muteStates) => muteStates?.hostVideoOff$ ?? NEVER),
      filter(() => enabled$.value),
      scope.bind(),
    )
    .subscribe(() => (cameraToRestore = false));

  return {
    enabled$,
    setEnabled(enabled): void {
      if (enabled === enabled$.value) return;
      const muteStates = muteStates$.value;
      if (enabled) {
        cameraToRestore = muteStates?.video.chosen$.value ?? false;
        enabled$.next(true);
        muteStates?.holdVideoOff(true);
      } else {
        enabled$.next(false);
        muteStates?.holdVideoOff(false);
        if (cameraToRestore) muteStates?.video.setEnabled$.value?.(true);
      }
    },
    reset(): void {
      cameraToRestore = false;
      enabled$.next(false);
      muteStates$.value?.holdVideoOff(false);
    },
    bind(muteStates): void {
      muteStates$.next(muteStates);
      muteStates.holdVideoOff(enabled$.value);
    },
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
