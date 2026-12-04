/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { BehaviorSubject, Subject } from "rxjs";
import { describe, expect, test, vi } from "vitest";

import {
  type DeviceMuteRequest,
  type DeviceMuteState,
  type HostRequest,
  nullHostBridge,
} from "../HostBridge";
import {
  deviceStub,
  flushPromises,
  mockMediaDevices,
  testScope,
  withTestScheduler,
} from "../utils/test";
import { constant } from "./Behavior";
import {
  createLowBandwidthMode,
  createLowBandwidthSwitchViewModel,
} from "./LowBandwidthMode";
import {
  type AudioOutputDeviceLabel,
  type DeviceLabel,
  type SelectedAudioOutputDevice,
} from "./MediaDevices";
import { MuteStates } from "./MuteStates";

describe("LowBandwidthMode", () => {
  test("starts off, and is turned on and off and reset without developer mode", () => {
    withTestScheduler(({ schedule, expectObservable }) => {
      const mode = createLowBandwidthMode(testScope());
      schedule("-ab-ar", {
        a: () => mode.setEnabled(true),
        b: () => mode.setEnabled(false),
        r: () => mode.reset(),
      });
      expectObservable(mode.enabled$).toBe("nyn-yn", { y: true, n: false });
    });
  });

  test("holds the camera off while on, and restores a camera chosen on", async () => {
    const { mode, muteStates, handler } = await callWithCamera(true);

    mode.setEnabled(true);
    await flushPromises();
    expect(muteStates.video.enabled$.value).toBe(false);
    expect(muteStates.video.setEnabled$.value).toBeNull();
    expect(handler).toHaveBeenLastCalledWith(false);

    mode.setEnabled(false);
    await flushPromises();
    expect(muteStates.video.enabled$.value).toBe(true);
    expect(handler).toHaveBeenLastCalledWith(true);
  });

  test("restores the camera when turned off through its switch", async () => {
    const { mode, muteStates, handler } = await callWithCamera(true);
    const vm = createLowBandwidthSwitchViewModel(mode);

    vm.setEnabled$.value(true);
    await flushPromises();
    expect(vm.enabled$.value).toBe(true);
    expect(muteStates.video.enabled$.value).toBe(false);

    vm.setEnabled$.value(false);
    await flushPromises();
    expect(vm.enabled$.value).toBe(false);
    expect(muteStates.video.enabled$.value).toBe(true);
    expect(handler).toHaveBeenLastCalledWith(true);
  });

  test("leaves a camera chosen off off", async () => {
    const { mode, muteStates, handler } = await callWithCamera(false);

    mode.setEnabled(true);
    await flushPromises();
    mode.setEnabled(false);
    await flushPromises();

    expect(muteStates.video.enabled$.value).toBe(false);
    expect(handler).not.toHaveBeenCalledWith(true);
  });

  test("saves a camera the earpiece had forced off as the user's choice", async () => {
    const { mode, muteStates, audioOutput } = await callWithCamera(true);
    audioOutput.next(earpiece);
    await flushPromises();
    expect(muteStates.video.enabled$.value).toBe(false);

    mode.setEnabled(true);
    audioOutput.next(speaker);
    await flushPromises();
    mode.setEnabled(false);
    await flushPromises();

    expect(muteStates.video.enabled$.value).toBe(true);
  });

  test("keeps the camera off after the mode where the host turned it off during it", async () => {
    const { mode, muteStates, deviceMute$ } = await callWithCamera(true);
    mode.setEnabled(true);
    await flushPromises();

    deviceMute$.next({ data: { video_enabled: false }, reply: vi.fn() });
    await flushPromises();
    mode.setEnabled(false);
    await flushPromises();

    expect(muteStates.video.enabled$.value).toBe(false);
  });

  test("ignores the host asking for the camera during the mode", async () => {
    const { mode, muteStates, deviceMute$ } = await callWithCamera(false);
    mode.setEnabled(true);
    await flushPromises();

    const reply = vi.fn();
    deviceMute$.next({ data: { video_enabled: true }, reply });
    await flushPromises();
    expect(reply).toHaveBeenCalledWith(
      expect.objectContaining({ video_enabled: false }),
    );
    mode.setEnabled(false);
    await flushPromises();

    expect(muteStates.video.enabled$.value).toBe(false);
  });

  test("leaves the camera off where it cannot come back when the mode ends", async () => {
    const { mode, muteStates, audioOutput } = await callWithCamera(true);
    mode.setEnabled(true);
    audioOutput.next(earpiece);
    await flushPromises();

    mode.setEnabled(false);
    await flushPromises();

    expect(muteStates.video.enabled$.value).toBe(false);
    expect(muteStates.video.setEnabled$.value).toBeNull();
  });

  test("forgets the camera to restore on reset, for a new call", async () => {
    const { mode, muteStates } = await callWithCamera(true);
    mode.setEnabled(true);
    await flushPromises();

    mode.reset();
    await flushPromises();
    expect(mode.enabled$.value).toBe(false);
    expect(muteStates.video.setEnabled$.value).not.toBeNull();
    expect(muteStates.video.enabled$.value).toBe(false);

    mode.setEnabled(true);
    mode.setEnabled(false);
    await flushPromises();
    expect(muteStates.video.enabled$.value).toBe(false);
  });

  test("holds rebuilt mute states off at once while on", async () => {
    const { mode } = await callWithCamera(true);
    mode.setEnabled(true);

    const { muteStates: rebuilt } = muteStatesWithCamera(true);
    mode.bind(rebuilt);
    await flushPromises();

    expect(rebuilt.video.enabled$.value).toBe(false);
    expect(rebuilt.video.setEnabled$.value).toBeNull();
  });
});

const speaker: SelectedAudioOutputDevice = {
  id: "speaker",
  virtualEarpiece: false,
};
const earpiece: SelectedAudioOutputDevice = {
  id: "earpiece",
  virtualEarpiece: false,
};

/** A joined call with a camera, the user's choice, and a host. */
async function callWithCamera(cameraOn: boolean): Promise<
  ReturnType<typeof muteStatesWithCamera> & {
    mode: ReturnType<typeof createLowBandwidthMode>;
  }
> {
  const call = muteStatesWithCamera(cameraOn);
  const mode = createLowBandwidthMode(testScope());
  mode.bind(call.muteStates);
  await flushPromises();
  expect(call.muteStates.video.enabled$.value).toBe(cameraOn);
  return { ...call, mode };
}

function muteStatesWithCamera(cameraOn: boolean): {
  muteStates: MuteStates;
  handler: ReturnType<typeof vi.fn<(desired: boolean) => Promise<boolean>>>;
  deviceMute$: Subject<HostRequest<DeviceMuteRequest, DeviceMuteState>>;
  audioOutput: BehaviorSubject<SelectedAudioOutputDevice>;
} {
  const deviceMute$ = new Subject<
    HostRequest<DeviceMuteRequest, DeviceMuteState>
  >();
  const audioOutput = new BehaviorSubject(speaker);
  const muteStates = new MuteStates(
    testScope(),
    mockMediaDevices({
      videoInput: {
        ...deviceStub,
        selected$: constant(undefined),
        available$: constant(
          new Map<string, DeviceLabel>([
            ["camera", { type: "name", name: "Camera" }],
          ]),
        ),
      },
      audioOutput: {
        ...deviceStub,
        available$: constant(
          new Map<string, AudioOutputDeviceLabel>([
            ["speaker", { type: "speaker" }],
            ["earpiece", { type: "earpiece" }],
          ]),
        ),
        selected$: audioOutput,
      },
    }),
    { audioEnabled: false, videoEnabled: cameraOn },
    { ...nullHostBridge, deviceMute$ },
  );
  const handler = vi.fn(async (desired: boolean) => Promise.resolve(desired));
  muteStates.video.setHandler(handler);
  return { muteStates, handler, deviceMute$, audioOutput };
}
