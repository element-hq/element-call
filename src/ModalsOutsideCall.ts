/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { ObservableScope, type Behavior } from "@element-hq/matrixrtc-sdk";
import { useEffect, useState } from "react";
import { map, Subject } from "rxjs";

import { useHostBridge } from "./HostBridge";
import { type ProfileClientParts } from "./profile/useProfile";
import { type ClientRageshakeParts } from "./rageshake/collect";
import {
  createAudioControlsModalViewModel$,
  type AudioControlsModalViewModel,
} from "./state/AudioControlsModalViewModel";
import {
  createDeveloperToolsModalViewModel$,
  type DeveloperToolsClientParts,
  type DeveloperToolsModalViewModel,
} from "./state/DeveloperToolsModalViewModel";
import {
  createPreferencesModalViewModel,
  type PreferencesModalViewModel,
} from "./state/PreferencesModalViewModel";
import {
  createProfileModalViewModel,
  type ProfileModalViewModel,
} from "./state/ProfileModalViewModel";
import {
  createRageshakeModalViewModel,
  type RageshakeModalViewModel,
} from "./state/RageshakeModalViewModel";
import {
  createVideoControlsModalViewModel,
  type VideoControlsModalViewModel,
} from "./state/VideoControlsModalViewModel";
import { useUrlParams } from "./UrlParams";

export interface ModalsOutsideCall {
  rageshakeModal: { show: () => void; vm: RageshakeModalViewModel };
  audioControlsModal: {
    show: () => void;
    vm$: Behavior<AudioControlsModalViewModel>;
  };
  videoControlsModal: { show: () => void; vm: VideoControlsModalViewModel };
  profileModal: { show: () => void; vm: ProfileModalViewModel } | undefined;
  preferencesModal: { show: () => void; vm: PreferencesModalViewModel };
  developerToolsModal$: Behavior<
    | {
        show: () => void;
        vm: DeveloperToolsModalViewModel;
      }
    | undefined
  >;
}

/**
 * React hook which creates view models for common modals to be used outside
 * calls. (This is a stopgap solution; really these should be retrieved from a
 * global state holder of some sort for the authenticated session, not created
 * in React.)
 *
 * @returns `undefined` initially, then the modals once they've been created.
 */
export function useModalsOutsideCall(
  client: ClientRageshakeParts & ProfileClientParts & DeveloperToolsClientParts,
): ModalsOutsideCall | undefined {
  const { controlledAudioDevices } = useUrlParams();
  const hostBridge = useHostBridge();
  const [modals, setModals] = useState<ModalsOutsideCall | undefined>(
    undefined,
  );

  useEffect(() => {
    const scope = new ObservableScope();

    const showRageshakeModal$ = new Subject<void>();
    const rageshakeModalVm = createRageshakeModalViewModel({
      scope,
      show$: showRageshakeModal$,
      roomId: undefined,
      client,
    });

    const showAudioControlsModal$ = new Subject<void>();
    const audioControlsModalVm$ = createAudioControlsModalViewModel$({
      scope,
      show$: showAudioControlsModal$,
      controlledAudioDevices,
    });

    const showVideoControlsModal$ = new Subject<void>();
    const videoControlsModalVm = createVideoControlsModalViewModel({
      scope,
      show$: showVideoControlsModal$,
    });

    const showProfileModal$ = new Subject<void>();
    const profileModalVm = createProfileModalViewModel({
      scope,
      show$: showProfileModal$,
      client,
      hostBridge,
    });

    const showPreferencesModal$ = new Subject<void>();
    const preferencesModalVm = createPreferencesModalViewModel({
      scope,
      show$: showPreferencesModal$,
    });

    const showDeveloperToolsModal$ = new Subject<void>();
    const developerToolsModalVm$ = createDeveloperToolsModalViewModel$({
      scope,
      show$: showDeveloperToolsModal$,
      client,
      inCall: undefined,
    });

    setModals({
      rageshakeModal: {
        show: () => showRageshakeModal$.next(),
        vm: rageshakeModalVm,
      },
      audioControlsModal: {
        show: () => showAudioControlsModal$.next(),
        vm$: audioControlsModalVm$,
      },
      videoControlsModal: {
        show: () => showVideoControlsModal$.next(),
        vm: videoControlsModalVm,
      },
      profileModal: profileModalVm && {
        show: () => showProfileModal$.next(),
        vm: profileModalVm,
      },
      preferencesModal: {
        show: () => showPreferencesModal$.next(),
        vm: preferencesModalVm,
      },
      developerToolsModal$: scope.behavior(
        developerToolsModalVm$.pipe(
          map(
            (vm) => vm && { show: () => showDeveloperToolsModal$.next(), vm },
          ),
        ),
      ),
    });

    return () => scope.end();
  }, [client, hostBridge, controlledAudioDevices]);

  return modals;
}
