/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  constant,
  type Behavior,
  type ObservableScope,
  mapScoped,
  type BackendConnection,
} from "@element-hq/matrixrtc-sdk";
import { type MatrixClient } from "matrix-js-sdk";
import { map, merge, type Observable, Subject, combineLatest } from "rxjs";

import { developerMode } from "../settings";

export type DeveloperToolsClientParts = Pick<
  MatrixClient,
  | "doesServerSupportUnstableFeature"
  | "getCrypto"
  | "getUserId"
  | "getDeviceId"
  | "getDomain"
  // To authenticate with a transport
  | "getLivekitToken"
  | "getOpenIdToken"
>;

export interface MediaConnectionInfo {
  connection: BackendConnection;
  /**
   * Whether this is the connection the local member publishes on.
   */
  local: boolean;
}

export interface KeyRotationInfo {
  /**
   * Whether the call is large enough that we have stopped rotating the media
   * key.
   */
  suppressed: boolean;
  participantCount: number;
}

export interface DeveloperToolsModalViewModel {
  open$: Behavior<boolean>;
  dismiss: () => void;
  roomId: string | undefined;
  hostname: string;
  version: string;
  client: DeveloperToolsClientParts;
  /**
   * A list of active media connections, `undefined` when not in a call.
   */
  mediaConnections$: Behavior<MediaConnectionInfo[] | undefined>;
  /**
   * The media key rotation state, or `undefined` when not in a call.
   */
  keyRotation$: Behavior<KeyRotationInfo | undefined>;
}

interface Props {
  scope: ObservableScope;
  /**
   * Emits whenever the user wishes to show the modal.
   */
  show$: Observable<void>;
  client: DeveloperToolsClientParts;
  /**
   * Data that is only available when in a call.
   */
  inCall:
    | {
        roomId: string;
        mediaConnections$: Behavior<BackendConnection[]>;
        localConnection$: Behavior<BackendConnection | undefined>;
        /**
         * Whether the slot has grown large enough that MatrixRTC has stopped
         * rotating the media encryption key.
         */
        keyRotationSuppressed$: Behavior<boolean>;
        /**
         * The number of participants currently in the call.
         */
        participantCount$: Behavior<number>;
      }
    | undefined;
  /**
   * Option to override the developer mode flag for testing.
   * @default {@link developerMode.value$}
   */
  developerMode$?: Behavior<boolean>;
}

export function createDeveloperToolsModalViewModel$({
  scope,
  show$,
  client,
  inCall,
  developerMode$ = developerMode.value$,
}: Props): Behavior<DeveloperToolsModalViewModel | undefined> {
  return scope.behavior(
    developerMode$.pipe(
      mapScoped((developerMode, scope) => {
        if (!developerMode) return undefined;

        const dismiss$ = new Subject<void>();

        const callInfo =
          inCall === undefined
            ? {
                roomId: undefined,
                mediaConnections$: constant(undefined),
                keyRotation$: constant(undefined),
              }
            : {
                roomId: inCall.roomId,
                mediaConnections$: scope.behavior(
                  combineLatest(
                    [inCall.mediaConnections$, inCall.localConnection$],
                    (connections, localConnection) =>
                      connections.map((connection) => ({
                        connection,
                        local: connection === localConnection,
                      })),
                  ),
                ),
                keyRotation$: scope.behavior(
                  combineLatest(
                    [inCall.keyRotationSuppressed$, inCall.participantCount$],
                    (suppressed, participantCount) => ({
                      suppressed,
                      participantCount,
                    }),
                  ),
                ),
              };

        return {
          open$: scope.behavior(
            merge(show$.pipe(map(() => true)), dismiss$.pipe(map(() => false))),
            false,
          ),
          dismiss: () => dismiss$.next(),
          hostname: window.location.hostname,
          version: import.meta.env.VITE_APP_VERSION || "dev",
          client,
          ...callInfo,
        };
      }),
    ),
  );
}
