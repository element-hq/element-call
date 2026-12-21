/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  mapScoped,
  type Behavior,
  type ObservableScope,
} from "@element-hq/matrixrtc-sdk";
import { map, merge, type Observable, Subject } from "rxjs";

import { iosDeviceMenu$ } from "./MediaDevices";

export type AudioControlsModalViewModel =
  | {
      /**
       * Render a modal.
       */
      type: "modal";
      open$: Behavior<boolean>;
      dismiss: () => void;
      /**
       * Whether the platform uses a list of combined input/output devices
       * controlled by the host.
       */
      controlledAudioDevices: boolean;
    }
  | {
      /**
       * Don't actually bother rendering a modal. In this variant, "showing the
       * modal" will simply show the platform's native audio output picker.
       */
      type: "native_picker";
    };

interface Props {
  scope: ObservableScope;
  /**
   * Emits whenever the user wishes to show the modal.
   */
  show$: Observable<void>;
  /**
   * Whether the host routes the audio itself, outside the browser, so that
   * the selected output device is never handed to the client. Defaults to
   * false.
   */
  controlledAudioDevices: boolean;
  /**
   * Option to override the iOS device menu flag for testing.
   * @default {@link iosDeviceMenu$}
   */
  iosDeviceMenu$?: Behavior<boolean>;
}

export function createAudioControlsModalViewModel$({
  scope,
  show$,
  controlledAudioDevices,
  iosDeviceMenu$: ios$ = iosDeviceMenu$,
}: Props): Behavior<AudioControlsModalViewModel> {
  return scope.behavior(
    ios$.pipe(
      mapScoped((ios, scope) => {
        if (ios && controlledAudioDevices) {
          // On iOS, just show the native audio device picker.
          show$.pipe(scope.bind()).subscribe(() => {
            window.controls.showNativeAudioDevicePicker?.();
            // call deprecated method for backwards compatibility.
            window.controls.showNativeOutputDevicePicker?.();
          });
          return { type: "native_picker" };
        } else {
          const dismiss$ = new Subject<void>();
          return {
            type: "modal",
            open$: scope.behavior(
              merge(
                show$.pipe(map(() => true)),
                dismiss$.pipe(map(() => false)),
              ),
              false,
            ),
            dismiss: () => dismiss$.next(),
            controlledAudioDevices,
          };
        }
      }),
    ),
  );
}
