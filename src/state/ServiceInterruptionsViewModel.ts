/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  filterBehavior,
  MediaConnectionState,
  type RemoteRTCMember,
  type BackendConnection,
  type ObservableScope,
  type ParticipationState,
} from "@element-hq/matrixrtc-sdk";
import {
  audit,
  combineLatest,
  filter,
  map,
  merge,
  of,
  startWith,
  switchMap,
  timer,
} from "rxjs";

import { type Behavior } from "./Behavior";

export type Service =
  | { name: "encryption-keys" }
  | { name: "reactions" }
  | { name: "screen-sharing" }
  | {
      name: "local-media";
      /**
       * The severity of the interruption; indicates how likely it is to
       * actually disrupt the call in practice.
       */
      severity: "warn" | "critical";
    }
  | {
      name: "remote-media";
      /**
       * The number of users affected, for the purpose of pluralising the
       * strings.
       */
      count: number;
    };

export interface ServiceInterruptionsViewModel {
  /**
   * A non-empty array of services which are temporarily unavailable.
   */
  unavailable$: Behavior<Service[]>;
}

/**
 * The minimum duration for which a service interruptions toast will be shown,
 * in milliseconds.
 */
const minimumShownDurationMs = 5000;

interface Props {
  scope: ObservableScope;
  participationState$: Behavior<ParticipationState>;
  localConnection$: Behavior<BackendConnection | undefined>;
  remoteMembers$: Behavior<Pick<RemoteRTCMember, "mediaConnection$">[]>;
}

export function createServiceInterruptionsViewModel$({
  scope,
  participationState$,
  localConnection$,
  remoteMembers$,
}: Props): Behavior<ServiceInterruptionsViewModel | undefined> {
  const localMediaInterrupted$ = scope.behavior(
    localConnection$.pipe(map(mediaInterrupted)),
  );
  /**
   * The number of remote members for which our media connections are currently
   * interrupted.
   */
  const remoteMediaInterruptionCount$ = scope.behavior(
    remoteMembers$.pipe(
      switchMap((members) =>
        members.length === 0
          ? of(0)
          : combineLatest(
              members.map((m) => m.mediaConnection$),
              (...connections) => connections.filter(mediaInterrupted).length,
            ),
      ),
    ),
  );

  const unavailableServices$ = scope.behavior<Service[]>(
    combineLatest(
      [
        participationState$,
        localMediaInterrupted$,
        remoteMediaInterruptionCount$,
      ],
      (
        participationState,
        localMediaInterrupted,
        remoteMediaInterruptionCount,
      ) => {
        const result: Service[] = [];
        if (participationState.kind === "reconnecting") {
          result.push({ name: "encryption-keys" });
          result.push({ name: "reactions" });
        }
        if (localMediaInterrupted) {
          result.push({ name: "screen-sharing" });
          result.push({ name: "local-media", severity: "critical" });
        } else if (participationState.kind === "reconnecting") {
          // MatrixRTC participation is interrupted. This won't necessarily
          // cause others to lose our media, but could prevent anyone new who
          // joins during the interruption from acquiring our keys, so present
          // it as a low-severity warning.
          result.push({ name: "local-media", severity: "warn" });
        }
        if (remoteMediaInterruptionCount > 0)
          result.push({
            name: "remote-media",
            count: remoteMediaInterruptionCount,
          });
        return result;
      },
    ),
  );

  const setUnavailableServices$ = unavailableServices$.pipe(
    filter((unavailable) => unavailable.length > 0),
  );
  const show$ = scope.behavior(
    unavailableServices$.pipe(map((unavailable) => unavailable.length > 0)),
  );

  return scope.behavior(
    merge(
      // Whenever some services are unavailable, set them immediately.
      setUnavailableServices$,
      // Hide service interruptions notice only once it has been shown for a
      // certain minimum duration. This ensures that the user always has enough
      // time to read the notice if they wish.
      show$.pipe(
        audit((show) => timer(show ? minimumShownDurationMs : 0)),
        startWith(show$.value),
        filter((show) => show === false),
        map(() => undefined),
      ),
    ).pipe(
      filterBehavior((unavailable) => unavailable !== undefined),
      map((unavailable$) => unavailable$ && { unavailable$ }),
    ),
  );
}

/**
 * Determines whether media on a certain {@link BackendConnection} is subject to
 * a service interruption.
 */
function mediaInterrupted(connection: BackendConnection | undefined): boolean {
  if (connection === undefined) return false;
  return (
    connection.state === MediaConnectionState.Reconnecting ||
    connection.state instanceof Error
  );
}
