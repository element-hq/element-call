/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { useEffect, useState } from "react";
import { type Observable } from "rxjs";

import { MuteStates } from "./MuteStates";
import { ObservableScope } from "./ObservableScope";
import { constant } from "./Behavior";
import { calculateInitialMuteState } from "./initialMuteState";
import { useMediaDevices } from "../MediaDevicesContext";
import { useHostBridge } from "../HostBridge";
import { useUrlParams } from "../UrlParams";

const neverLowBandwidth$ = constant(false);

/**
 * Audio and video mute state, kept in step with the host.
 *
 * `null` until the media devices have been looked at, since what the user
 * starts muted depends on what they have.
 *
 * Whoever shows the user their own camera owns one of these. Note there should
 * only ever be one alive at a time: each reports the user's mute state to the
 * host, so two would have them talking over each other.
 *
 * @param lowBandwidth$ Whether the call has given up video, which holds the
 *   camera off. Keep it stable: a new one rebuilds the mute states.
 */
export function useMuteStates(
  lowBandwidth$: Observable<boolean> = neverLowBandwidth$,
): MuteStates | null {
  const urlParams = useUrlParams();
  const hostBridge = useHostBridge();
  const devices = useMediaDevices();
  const [muteStates, setMuteStates] = useState<MuteStates | null>(null);

  useEffect(() => {
    const scope = new ObservableScope();
    setMuteStates(
      new MuteStates(
        scope,
        devices,
        calculateInitialMuteState(
          urlParams.skipLobby,
          urlParams.callIntent,
          hostBridge.allowJoinUnmutedViaIntent,
          urlParams.initialAudioEnabled ?? true,
          urlParams.initialVideoEnabled ?? true,
        ),
        hostBridge,
        lowBandwidth$,
      ),
    );
    return (): void => scope.end();
  }, [devices, urlParams, hostBridge, lowBandwidth$]);

  return muteStates;
}
