/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  BehaviorSubject,
  catchError,
  combineLatest,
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
  /** True while the app may not use the device. */
  denied$: Behavior<boolean>;
  /** Called once the device opened. */
  reportOpened: () => void;
  /** Called with the error the device failed to open with. */
  reportFailed: (error: unknown) => void;
}

export interface DevicePermissions {
  microphone: DevicePermission;
  camera: DevicePermission;
}

/**
 * Whether the app may use the microphone and the camera, as the browser's
 * Permissions API tells it, followed as the user changes it.
 *
 * Where the API can't say, a device is denied once it fails to open for want
 * of permission, until it next opens. Where the API says the user is still to
 * be asked, a failure is a dismissed prompt and leaves the device allowed, so
 * that its button asks again.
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
  const failedForPermission$ = new BehaviorSubject(false);
  return {
    denied$: scope.behavior(
      combineLatest([permissionState$(name), failedForPermission$]).pipe(
        map(([state, failed]) =>
          state === undefined ? failed : state === "denied",
        ),
      ),
    ),
    reportOpened: (): void => failedForPermission$.next(false),
    reportFailed: (error): void => {
      if (isPermissionDenied(error)) failedForPermission$.next(true);
    },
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

/** Whether an error, or the browser error the SDK wrapped, is the user saying no. */
export function isPermissionDenied(e: unknown): boolean {
  const cause = e instanceof Error && e.cause !== undefined ? e.cause : e;
  return cause instanceof DOMException && cause.name === "NotAllowedError";
}
