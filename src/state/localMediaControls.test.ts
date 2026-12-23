/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/lib/logger";
import { BehaviorSubject } from "rxjs";
import { describe, expect, it, vi } from "vitest";

import { mockDevicePermission, testScope } from "../utils/test";
import { constant } from "./Behavior";
import { followMuteState, type TrackSupply } from "./localMediaControls";
import { type Handler } from "./MuteStates";

describe("followMuteState", () => {
  it("switches the device off when it becomes denied", () => {
    const { denied$, setEnabled } = setup();
    expect(setEnabled).not.toHaveBeenCalled();

    denied$.next(true);
    expect(setEnabled).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("leaves the switch alone when the device is allowed again", () => {
    const { denied$, setEnabled } = setup();
    denied$.next(true);
    setEnabled.mockClear();

    denied$.next(false);
    expect(setEnabled).not.toHaveBeenCalled();
  });

  it("tells the permission the device opened", async () => {
    const { turnOn, permission } = setup();

    await expect(turnOn()).resolves.toBe(true);
    expect(permission.reportOpened).toHaveBeenCalled();
    expect(permission.reportFailed).not.toHaveBeenCalled();
  });

  it("flips the switch back and tells the permission why", async () => {
    const refusal = new DOMException("Permission denied", "NotAllowedError");
    const { turnOn, permission } = setup({
      publish: async () => Promise.reject(refusal),
    });

    await expect(turnOn()).resolves.toBe(false);
    expect(permission.reportFailed).toHaveBeenCalledWith(refusal);
    expect(permission.reportOpened).not.toHaveBeenCalled();
  });
});

/**
 * Follows a switch for a device the app may use, with no track yet: turning
 * it on publishes.
 */
function setup(
  supply: TrackSupply = { publish: async () => Promise.resolve() },
): {
  denied$: BehaviorSubject<boolean>;
  setEnabled: ReturnType<typeof vi.fn<(enabled: boolean) => void>>;
  turnOn: () => Promise<boolean>;
  permission: ReturnType<typeof mockDevicePermission>;
} {
  let handler: Handler | undefined;
  const denied$ = new BehaviorSubject(false);
  const permission = { ...mockDevicePermission(), denied$ };
  const setEnabled = vi.fn<(enabled: boolean) => void>();
  followMuteState(
    testScope(),
    {
      setHandler: (h): void => {
        handler = h;
      },
      unsetHandler: vi.fn(),
      enabled$: constant(false),
      setEnabled$: constant(setEnabled),
    },
    constant(undefined),
    supply,
    permission,
    "microphone",
    logger,
  );
  return {
    denied$,
    setEnabled,
    turnOn: async () => handler!(true),
    permission,
  };
}
