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
  /** False until the browser has answered, or has shown that it can't. */
  known$: Behavior<boolean>;
  /**
   * Forgets a refusal the browser couldn't confirm, so that the next open
   * asks for the device again. Undefined unless such a refusal is what denies
   * the device.
   */
  forgetRefusal$: Behavior<(() => void) | undefined>;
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
 * of permission. It stays denied until it next opens, or until the refusal is
 * forgotten. Where the API says the user is still to be asked, a failure is a
 * dismissed prompt and leaves the device allowed, so that its button asks
 * again.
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
  const forgetRefusal = (): void => failedForPermission$.next(false);
  const answer$ = scope.behavior(permissionAnswer$(name));
  const answerAndFailure$ = combineLatest([answer$, failedForPermission$]);
  return {
    denied$: scope.behavior(
      answerAndFailure$.pipe(
        map(([answer, failed]) =>
          answer === "unanswerable" ? failed : answer === "denied",
        ),
      ),
    ),
    known$: scope.behavior(answer$.pipe(map((answer) => answer !== undefined))),
    forgetRefusal$: scope.behavior(
      answerAndFailure$.pipe(
        map(([answer, failed]) =>
          answer === "unanswerable" && failed ? forgetRefusal : undefined,
        ),
      ),
    ),
    reportOpened: forgetRefusal,
    reportFailed: (error): void => {
      if (isPermissionDenied(error)) failedForPermission$.next(true);
    },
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

/** Whether an error, or the browser error the SDK wrapped, is the user saying no. */
export function isPermissionDenied(e: unknown): boolean {
  const cause = e instanceof Error && e.cause !== undefined ? e.cause : e;
  return cause instanceof DOMException && cause.name === "NotAllowedError";
}
