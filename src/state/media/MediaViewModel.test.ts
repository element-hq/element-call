/*
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type BackendConnection,
  constant,
  MediaConnectionState,
} from "@element-hq/matrixrtc-sdk";
import { waitFor } from "@testing-library/dom";
import { BehaviorSubject } from "rxjs";
import { expect, onTestFinished, test, vi } from "vitest";

import { showConnectionStats } from "../../settings";
import {
  exampleTransport,
  mockAudioTrack,
  mockLocalMedia,
  mockMediaDevices,
  mockRemoteMedia,
  mockRemoteScreenShare,
  mockRtcMembership,
  type MockTracks,
  mockVideoTrack,
  withTestScheduler,
} from "../../utils/test";
import { EncryptionStatus } from "./MemberMediaViewModel";

const platformMock = vi.hoisted(() => vi.fn(() => "desktop"));
vi.mock("../../Platform", () => ({
  get platform(): string {
    return platformMock();
  },
}));

const rtcMembership = mockRtcMembership("@alice:example.org", "AAAA");

test("control a participant's volume", () => {
  const setVolume = vi.fn();
  const vm = mockRemoteMedia(rtcMembership, {}, [
    mockAudioTrack({ setVolume }),
  ]);
  withTestScheduler(({ expectObservable, schedule }) => {
    schedule("-ab---c---d|", {
      a() {
        // Try muting by toggling
        vm.togglePlaybackMuted();
        expect(setVolume).toHaveBeenLastCalledWith(0);
      },
      b() {
        // Try unmuting by dragging the slider back up
        vm.adjustPlaybackVolume(0.6);
        vm.adjustPlaybackVolume(0.8);
        vm.commitPlaybackVolume();
        expect(setVolume).toHaveBeenCalledWith(0.6);
        expect(setVolume).toHaveBeenLastCalledWith(0.8);
      },
      c() {
        // Try muting by dragging the slider back down
        vm.adjustPlaybackVolume(0.2);
        vm.adjustPlaybackVolume(0);
        vm.commitPlaybackVolume();
        expect(setVolume).toHaveBeenCalledWith(0.2);
        expect(setVolume).toHaveBeenLastCalledWith(0);
      },
      d() {
        // Try unmuting by toggling
        vm.togglePlaybackMuted();
        // The volume should return to the last non-zero committed volume
        expect(setVolume).toHaveBeenLastCalledWith(0.8);
      },
    });
    expectObservable(vm.playbackVolume$).toBe("ab(cd)(ef)g", {
      a: 1,
      b: 0,
      c: 0.6,
      d: 0.8,
      e: 0.2,
      f: 0,
      g: 0.8,
    });
  });
});

test("control a participant's screen share volume", () => {
  const setVolume = vi.fn();
  const vm = mockRemoteScreenShare(rtcMembership, {}, [
    mockAudioTrack({ source: "screenShareAudio", setVolume }),
  ]);
  withTestScheduler(({ expectObservable, schedule }) => {
    schedule("-ab---c---d|", {
      a() {
        vm.togglePlaybackMuted();
        expect(setVolume).toHaveBeenLastCalledWith(0);
      },
      b() {
        vm.adjustPlaybackVolume(0.6);
        vm.adjustPlaybackVolume(0.8);
        vm.commitPlaybackVolume();
        expect(setVolume).toHaveBeenCalledWith(0.6);
        expect(setVolume).toHaveBeenLastCalledWith(0.8);
      },
      c() {
        vm.adjustPlaybackVolume(0.2);
        vm.adjustPlaybackVolume(0);
        vm.commitPlaybackVolume();
        expect(setVolume).toHaveBeenCalledWith(0.2);
        expect(setVolume).toHaveBeenLastCalledWith(0);
      },
      d() {
        vm.togglePlaybackMuted();
        expect(setVolume).toHaveBeenLastCalledWith(0.8);
      },
    });
    expectObservable(vm.playbackVolume$).toBe("ab(cd)(ef)g", {
      a: 1,
      b: 0,
      c: 0.6,
      d: 0.8,
      e: 0.2,
      f: 0,
      g: 0.8,
    });
  });
  expect(vm.audioEnabled$.value).toBe(true);
});

test("local media remembers whether it should always be shown", () => {
  const vm1 = mockLocalMedia(rtcMembership, {}, [], mockMediaDevices({}));
  withTestScheduler(({ expectObservable, schedule }) => {
    schedule("-a|", { a: () => vm1.setAlwaysShow(false) });
    expectObservable(vm1.alwaysShow$).toBe("ab", { a: true, b: false });
  });
  // Next local media should start out *not* always shown
  const vm2 = mockLocalMedia(rtcMembership, {}, [], mockMediaDevices({}));
  withTestScheduler(({ expectObservable, schedule }) => {
    schedule("-a|", { a: () => vm2.setAlwaysShow(true) });
    expectObservable(vm2.alwaysShow$).toBe("ab", { a: false, b: true });
  });
});

test("switch cameras", async () => {
  // Camera switching is only available on mobile
  platformMock.mockReturnValue("android");
  onTestFinished(() => void platformMock.mockReset());
  const facingMode$ = new BehaviorSubject<"user" | "environment" | undefined>(
    "user",
  );
  // The SDK restarts the camera the other way round and says which device it
  // ended up on
  const switchFacingMode = vi.fn(async (): Promise<string> => {
    const back = facingMode$.value === "user";
    facingMode$.next(back ? "environment" : "user");
    return Promise.resolve(back ? "back camera" : "front camera");
  });
  const selectVideoInput = vi.fn();
  const vm = mockLocalMedia(
    rtcMembership,
    {},
    [mockVideoTrack({ facingMode$, switchFacingMode })],
    mockMediaDevices({
      videoInput: {
        available$: constant(new Map()),
        selected$: constant(undefined),
        select: selectVideoInput,
      },
    }),
  );
  expect(vm.mirror$.value).toBe(true);

  // Switch to back camera
  vm.switchCamera$.value!();
  expect(switchFacingMode).toHaveBeenCalledTimes(1);
  await waitFor(() => {
    expect(selectVideoInput).toHaveBeenCalledWith("back camera");
  });
  expect(vm.mirror$.value).toBe(false);

  // Switch to front camera
  vm.switchCamera$.value!();
  expect(switchFacingMode).toHaveBeenCalledTimes(2);
  await waitFor(() => {
    expect(selectVideoInput).toHaveBeenLastCalledWith("front camera");
  });
  expect(vm.mirror$.value).toBe(true);
});

test("no camera switch where the facing mode is unknown", () => {
  platformMock.mockReturnValue("android");
  onTestFinished(() => void platformMock.mockReset());
  const vm = mockLocalMedia(
    rtcMembership,
    {},
    [mockVideoTrack()],
    mockMediaDevices({}),
  );
  expect(vm.switchCamera$.value).toBeNull();
});

test("remote media is interrupted while its media has not arrived", () => {
  const vm = mockRemoteMedia(rtcMembership, {}, null);
  expect(vm.interruption$.value).toEqual({ kind: "not-arrived" });
});

test("remote media is not interrupted once its media is there", () => {
  const vm = mockRemoteMedia(rtcMembership, {}, []);
  expect(vm.interruption$.value).toBeNull();
});

test("remote media stops being interrupted once its tracks arrive, however few", () => {
  const tracks$ = new BehaviorSubject<MockTracks>(null);
  const vm = mockRemoteMedia(rtcMembership, {}, tracks$);
  expect(vm.interruption$.value).toEqual({ kind: "not-arrived" });
  expect(vm.encryptionStatus$.value).toBe(EncryptionStatus.Connecting);
  tracks$.next([]);
  expect(vm.interruption$.value).toBeNull();
});

test("local media never reports an encryption problem", () => {
  const vm = mockLocalMedia(rtcMembership, {}, [], mockMediaDevices({}));
  expect(vm.encryptionStatus$.value).toBe(EncryptionStatus.Okay);
});

test("remote media is not interrupted when user does not intend to publish anywhere", () => {
  const vm = mockRemoteMedia(rtcMembership, {}, null, {});
  expect(vm.interruption$.value).toBeNull();
});

test("remote media is interrupted while the connection it arrives over is down", () => {
  withTestScheduler(({ behavior, expectObservable }) => {
    // The connection drops on frame 1, comes back, then fails on frame 4
    const connectionInputMarbles = "  cr-ce";
    const expectedInterruptionMarbles = "nr-nf";
    const unreachable = new Error("unreachable");
    const connection = (
      state: BackendConnection["state"],
    ): BackendConnection => ({
      transport: exampleTransport,
      serverName: "example.org",
      state,
      resolved: undefined,
      quality: null,
    });

    const vm = mockRemoteMedia(rtcMembership, {}, [], {
      transport: exampleTransport,
      mediaConnection$: behavior(connectionInputMarbles, {
        c: connection(MediaConnectionState.Connected),
        r: connection(MediaConnectionState.Reconnecting),
        e: connection(unreachable),
      }),
    });
    expectObservable(vm.interruption$).toBe(expectedInterruptionMarbles, {
      n: null,
      r: { kind: "reconnecting" },
      f: { kind: "failed", error: unreachable },
    });
  });
});

test("audio and video follow the tracks' mute state", () => {
  const vm = mockRemoteMedia(rtcMembership, {}, [
    mockAudioTrack({ muted$: constant(false) }),
    mockVideoTrack({ muted$: constant(true) }),
  ]);
  expect(vm.audioEnabled$.value).toBe(true);
  expect(vm.videoEnabled$.value).toBe(false);
});

test("user media polls stream stats only while the setting is on", () => {
  onTestFinished(() => showConnectionStats.setValue(false));

  withTestScheduler(({ cold, expectObservable, schedule }) => {
    const stats = { type: "inbound-rtp" } as RTCInboundRtpStreamStats;
    const vm = mockRemoteMedia(rtcMembership, {}, [
      mockAudioTrack({ stats$: () => cold("-s", { s: { ...stats } }) }),
    ]);
    schedule("-t-f-t", {
      t: () => showConnectionStats.setValue(true),
      f: () => showConnectionStats.setValue(false),
    });

    expectObservable(vm.audioStreamStats$).toBe("u-s---s", {
      u: undefined,
      s: stats,
    });
  });
});

test("stream stats can be enabled before creating media", () => {
  showConnectionStats.setValue(true);
  onTestFinished(() => showConnectionStats.setValue(false));

  withTestScheduler(({ cold, expectObservable }) => {
    const stats = { type: "inbound-rtp" } as RTCInboundRtpStreamStats;
    const vm = mockRemoteMedia(rtcMembership, {}, [
      mockAudioTrack({ stats$: () => cold("-s", { s: stats }) }),
    ]);

    expectObservable(vm.audioStreamStats$).toBe("us", {
      u: undefined,
      s: stats,
    });
  });
});
