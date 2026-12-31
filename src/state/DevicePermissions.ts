/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  catchError,
  defer,
  fromEvent,
  map,
  type Observable,
  of,
  startWith,
  switchMap,
} from "rxjs";

import { type Behavior } from "./Behavior";
import { type ObservableScope } from "./ObservableScope";

/** Whether the app may use one capture device. */
export interface DevicePermission {
  /** True while the browser says the app may not use the device. */
  denied$: Behavior<boolean>;
  /** False until the browser has answered, or has shown that it can't. */
  known$: Behavior<boolean>;
}

export interface DevicePermissions {
  microphone: DevicePermission;
  camera: DevicePermission;
}

/**
 * Whether the app may use the microphone and the camera, as the browser's
 * Permissions API tells it, followed as the user changes it.
 *
 * Where the API can't say, a device counts as allowed: opening it is what
 * asks.
 */
export function createDevicePermissions(
  scope: ObservableScope,
): DevicePermissions {
  return {
    microphone: createDevicePermission(scope, "microphone"),
    camera: createDevicePermission(scope, "camera"),
  };
}

function createDevicePermission(
  scope: ObservableScope,
  name: "microphone" | "camera",
): DevicePermission {
  const answer$ = scope.behavior(permissionAnswer$(name));
  return {
    denied$: scope.behavior(answer$.pipe(map((answer) => answer === "denied"))),
    known$: scope.behavior(answer$.pipe(map((answer) => answer !== undefined))),
  };
}

type PermissionAnswer = PermissionState | "unanswerable";

/** The browser's answer, or undefined while it is awaited. */
function permissionAnswer$(
  name: PermissionName,
): Observable<PermissionAnswer | undefined> {
  const answers$: Observable<PermissionAnswer> = defer(async () =>
    navigator.permissions?.query({ name }),
  ).pipe(
    switchMap((status) =>
      status === undefined
        ? of("unanswerable" as const)
        : fromEvent(status, "change").pipe(
            startWith(undefined),
            map(() => status.state),
          ),
    ),
    // Some browsers can't be asked about these devices
    catchError(() => of("unanswerable" as const)),
  );
  return answers$.pipe(startWith<PermissionAnswer | undefined>(undefined));
}
