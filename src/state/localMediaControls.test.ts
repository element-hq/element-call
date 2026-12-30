/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { MatrixRTCError } from "@element-hq/matrixrtc-sdk";
import { logger } from "matrix-js-sdk/lib/logger";
import { BehaviorSubject } from "rxjs";
import { describe, expect, it, vi } from "vitest";

import { flushPromises, mockDevicePermission, testScope } from "../utils/test";
import { constant } from "./Behavior";
import { followMuteState } from "./localMediaControls";
import {
  type DeviceLabel,
  type MediaDevice,
  type SelectedDevice,
} from "./MediaDevices";
import { MuteState } from "./MuteStates";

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

  it("does not publish a device that was denied before it could be controlled", async () => {
    const scope = testScope();
    const available$ = new BehaviorSubject(new Map<string, DeviceLabel>());
    const denied$ = new BehaviorSubject(false);
    const known$ = new BehaviorSubject(false);
    const muteState = new MuteState(
      scope,
      {
        available$,
        selected$: constant({ id: "cam" }),
        select(): void {},
      } as unknown as MediaDevice<DeviceLabel, SelectedDevice>,
      true,
      constant(false),
    );
    const publish = vi.fn<() => Promise<void>>().mockResolvedValue();
    followMuteState(
      scope,
      muteState,
      constant(undefined),
      { publish },
      { denied$, known$ },
      "camera",
      logger,
    );
    denied$.next(true);

    available$.next(new Map([["cam", { type: "name", name: "Camera" }]]));
    await flushPromises();
    expect(muteState.syncing$.value).toBe(true);

    known$.next(true);
    await flushPromises();
    expect(publish).not.toHaveBeenCalled();
    expect(muteState.enabled$.value).toBe(false);
    expect(muteState.syncing$.value).toBe(false);

    denied$.next(false);
    muteState.toggle$.value!();
    await flushPromises();
    expect(publish).toHaveBeenCalledOnce();
    expect(muteState.enabled$.value).toBe(true);
  });

  it("ends the switch's loading, off, when a publish is refused late, and lets it ask again", async () => {
    const scope = testScope();
    const available$ = new BehaviorSubject(new Map<string, DeviceLabel>());
    const muteState = new MuteState(
      scope,
      {
        available$,
        selected$: constant({ id: "cam" }),
        select(): void {},
      } as unknown as MediaDevice<DeviceLabel, SelectedDevice>,
      true,
      constant(false),
    );
    const refused = Promise.withResolvers<void>();
    const publish = vi
      .fn<() => Promise<void>>()
      .mockReturnValueOnce(refused.promise)
      .mockResolvedValue();
    followMuteState(
      scope,
      muteState,
      constant(undefined),
      { publish },
      mockDevicePermission(),
      "camera",
      logger,
    );

    // As at the start of a call: on by default, so the camera is published
    available$.next(new Map([["cam", { type: "name", name: "Camera" }]]));
    await flushPromises();
    expect(publish).toHaveBeenCalledOnce();
    expect(muteState.syncing$.value).toBe(true);
    expect(muteState.enabled$.value).toBe(false);

    refused.reject(
      new MatrixRTCError("NotAllowedError", undefined, undefined, {
        cause: new DOMException("Permission denied", "NotAllowedError"),
      }),
    );
    await flushPromises();
    expect(muteState.syncing$.value).toBe(false);
    expect(muteState.enabled$.value).toBe(false);

    muteState.toggle$.value!();
    await flushPromises();
    expect(publish).toHaveBeenCalledTimes(2);
    expect(muteState.enabled$.value).toBe(true);
    expect(muteState.syncing$.value).toBe(false);
  });
});

/** Follows a switch that is on, for a device the app may use. */
function setup(): {
  denied$: BehaviorSubject<boolean>;
  setEnabled: ReturnType<typeof vi.fn<(enabled: boolean) => void>>;
} {
  const denied$ = new BehaviorSubject(false);
  const setEnabled = vi.fn<(enabled: boolean) => void>();
  followMuteState(
    testScope(),
    {
      setHandler: vi.fn(),
      unsetHandler: vi.fn(),
      enabled$: constant(true),
      setEnabled$: constant(setEnabled),
    },
    constant(undefined),
    { publish: async () => Promise.resolve() },
    { ...mockDevicePermission(), denied$ },
    "microphone",
    logger,
  );
  return { denied$, setEnabled };
}
