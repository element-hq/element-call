/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, expect, test, vi } from "vitest";

import { flushPromises, testScope } from "../utils/test";
import { createDevicePermissions } from "./DevicePermissions";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("follows the browser's answer, as the user changes it", async () => {
  const camera = stubPermission("denied");
  stubPermissionsApi({ camera, microphone: stubPermission("granted") });
  const { microphone, camera: cameraPermission } =
    createDevicePermissions(testScope());
  await flushPromises();

  expect(cameraPermission.denied$.value).toBe(true);
  expect(microphone.denied$.value).toBe(false);

  camera.change("granted");
  expect(cameraPermission.denied$.value).toBe(false);
  camera.change("denied");
  expect(cameraPermission.denied$.value).toBe(true);
});

test("is known only once the browser has answered", async () => {
  stubPermissionsApi({
    camera: stubPermission("denied"),
    microphone: stubPermission("granted"),
  });
  const { microphone, camera } = createDevicePermissions(testScope());
  expect(microphone.known$.value).toBe(false);
  expect(camera.known$.value).toBe(false);
  expect(camera.denied$.value).toBe(false);

  await flushPromises();
  expect(microphone.known$.value).toBe(true);
  expect(camera.known$.value).toBe(true);
});

test("a device the user is still to be asked for is allowed", async () => {
  stubPermissionsApi({
    camera: stubPermission("prompt"),
    microphone: stubPermission("prompt"),
  });
  const { microphone, camera } = createDevicePermissions(testScope());
  await flushPromises();

  expect(microphone.denied$.value).toBe(false);
  expect(camera.denied$.value).toBe(false);
});

test("a browser without the API allows the devices", async () => {
  vi.stubGlobal("navigator", {});
  const { microphone, camera } = createDevicePermissions(testScope());
  await flushPromises();

  expect(microphone.denied$.value).toBe(false);
  expect(camera.denied$.value).toBe(false);
  expect(microphone.known$.value).toBe(true);
  expect(camera.known$.value).toBe(true);
});

test("a browser that refuses the query allows the devices", async () => {
  vi.stubGlobal("navigator", {
    permissions: {
      query: async (): Promise<never> =>
        Promise.reject(new TypeError("unsupported permission name")),
    },
  });
  const { microphone } = createDevicePermissions(testScope());
  await flushPromises();

  expect(microphone.denied$.value).toBe(false);
  expect(microphone.known$.value).toBe(true);
});

interface StubbedPermission {
  status: PermissionStatus;
  /** Changes the answer, as the user does in the browser's settings. */
  change: (state: PermissionState) => void;
}

function stubPermission(state: PermissionState): StubbedPermission {
  const status = Object.assign(new EventTarget(), { state });
  return {
    status: status as unknown as PermissionStatus,
    change: (next): void => {
      status.state = next;
      status.dispatchEvent(new Event("change"));
    },
  };
}

function stubPermissionsApi(
  answers: Record<"camera" | "microphone", StubbedPermission>,
): void {
  vi.stubGlobal("navigator", {
    permissions: {
      query: async ({
        name,
      }: {
        name: "camera" | "microphone";
      }): Promise<PermissionStatus> => Promise.resolve(answers[name].status),
    },
  });
}
