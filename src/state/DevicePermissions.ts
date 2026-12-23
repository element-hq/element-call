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
  return {
    denied$: scope.behavior(
      permissionState$(name).pipe(map((state) => state === "denied")),
    ),
  };
}

/** The browser's answer, or undefined while it is unknown or can't be had. */
function permissionState$(
  name: PermissionName,
): Observable<PermissionState | undefined> {
  const answers$: Observable<PermissionState | undefined> = defer(async () =>
    navigator.permissions?.query({ name }),
  ).pipe(
    switchMap((status) =>
      status === undefined
        ? of(undefined)
        : fromEvent(status, "change").pipe(
            startWith(undefined),
            map(() => status.state),
          ),
    ),
    // Some browsers can't be asked about these devices
    catchError(() => of(undefined)),
  );
  return answers$.pipe(startWith<PermissionState | undefined>(undefined));
}
