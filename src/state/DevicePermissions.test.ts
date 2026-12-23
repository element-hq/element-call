/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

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

describe("where the browser can be asked", () => {
  test("a dismissed prompt leaves the device allowed, to ask again", async () => {
    stubPermissionsApi({
      camera: stubPermission("prompt"),
      microphone: stubPermission("prompt"),
    });
    const { microphone } = createDevicePermissions(testScope());
    await flushPromises();

    microphone.reportFailed(refusal());
    expect(microphone.denied$.value).toBe(false);
  });

  test("its refusal is not one to forget", async () => {
    stubPermissionsApi({
      camera: stubPermission("denied"),
      microphone: stubPermission("granted"),
    });
    const { camera } = createDevicePermissions(testScope());
    await flushPromises();

    camera.reportFailed(refusal());
    expect(camera.denied$.value).toBe(true);
    expect(camera.forgetRefusal$.value).toBeUndefined();
  });
});

describe("where the browser can't be asked", () => {
  beforeEach(() => {
    vi.stubGlobal("navigator", {});
  });

  test("a refused open denies the device until it opens", async () => {
    const { camera } = createDevicePermissions(testScope());
    await flushPromises();
    expect(camera.denied$.value).toBe(false);

    camera.reportFailed(refusal());
    expect(camera.denied$.value).toBe(true);
    camera.reportOpened();
    expect(camera.denied$.value).toBe(false);
  });

  test("a refused open can be forgotten, to ask again", async () => {
    const { camera } = createDevicePermissions(testScope());
    await flushPromises();
    expect(camera.forgetRefusal$.value).toBeUndefined();

    camera.reportFailed(refusal());
    camera.forgetRefusal$.value!();
    expect(camera.denied$.value).toBe(false);
    expect(camera.forgetRefusal$.value).toBeUndefined();
  });

  test("a query it refuses counts as not being able to ask", async () => {
    vi.stubGlobal("navigator", {
      permissions: {
        query: async (): Promise<never> =>
          Promise.reject(new TypeError("unsupported permission name")),
      },
    });
    const { microphone } = createDevicePermissions(testScope());
    await flushPromises();

    microphone.reportFailed(refusal());
    expect(microphone.denied$.value).toBe(true);
  });

  test("the refusal is found inside the error the SDK wraps it in", async () => {
    const { microphone } = createDevicePermissions(testScope());
    await flushPromises();

    microphone.reportFailed(
      new Error("Failed to publish", { cause: refusal() }),
    );
    expect(microphone.denied$.value).toBe(true);
  });

  test("any other failure leaves the device allowed", async () => {
    const { microphone } = createDevicePermissions(testScope());
    await flushPromises();

    microphone.reportFailed(new DOMException("No device", "NotFoundError"));
    expect(microphone.denied$.value).toBe(false);
  });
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

function refusal(): DOMException {
  return new DOMException("Permission denied", "NotAllowedError");
}
