/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/lib/logger";
import { describe, expect, it, vi } from "vitest";

import { mockDevicePermission, testScope } from "../utils/test";
import { constant } from "./Behavior";
import { followMuteState, type TrackSupply } from "./localMediaControls";
import { type Handler } from "./MuteStates";

describe("followMuteState", () => {
  it("tells the permission the device opened", async () => {
    const { turnOn, permission } = setup({
      publish: async () => Promise.resolve(),
    });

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

/** Follows a switch that is off, with no track yet: turning it on publishes. */
function setup(supply: TrackSupply): {
  turnOn: () => Promise<boolean>;
  permission: ReturnType<typeof mockDevicePermission>;
} {
  let handler: Handler | undefined;
  const permission = mockDevicePermission();
  followMuteState(
    testScope(),
    {
      setHandler: (h): void => {
        handler = h;
      },
      unsetHandler: vi.fn(),
      enabled$: constant(false),
    },
    constant(undefined),
    supply,
    permission,
    "microphone",
    logger,
  );
  return { turnOn: async () => handler!(true), permission };
}
