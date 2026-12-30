/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  createRTCSlot,
  E2eeType,
  type LocalVideoMediaTrack,
  MatrixRTCMode,
  MediaConnectionState,
  ObservableScope,
  type RTCParticipation,
  type RTCSlot,
} from "@element-hq/matrixrtc-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createScenarioBackend, type ScenarioBackend } from "./backend";
import { person } from "./helper";
import { type Resolution, RESOLUTIONS } from "./media/mockTracks";

const alice = person("Alice");
const bob = person("Bob");

let scope: ObservableScope;
let backend: ScenarioBackend;
let slot: RTCSlot;

beforeEach(() => {
  vi.useFakeTimers();
  scope = new ObservableScope();
  backend = createScenarioBackend();
  slot = createRTCSlot(scope, backend, {
    encryptionSystem: { kind: E2eeType.NONE },
  });
});

afterEach(() => {
  scope.end();
  backend.dispose();
  vi.useRealTimers();
});

describe("a real slot on the scenario backend", () => {
  it.each(["legacy", "sticky"] as const)(
    "sees a remote %s membership come and go",
    async (mode) => {
      backend.joinCall(alice, { mode });
      await settle();
      expect(slot.members$.value.map((member) => member.userId)).toEqual([
        alice.userId,
      ]);
      expect(slot.members$.value[0].displayName$.value).toBe("Alice");

      backend.leaveCall(alice);
      await settle();
      expect(slot.members$.value).toEqual([]);
    },
  );

  it("keeps the earlier membership of a sticky member that joins again under another id", async () => {
    backend.joinCall(alice, { mode: "sticky" });
    backend.vanish(alice);
    backend.joinCall(alice, { mode: "sticky", memberId: "rejoined" });
    await settle();
    expect(slot.members$.value.map((member) => member.userId)).toEqual([
      alice.userId,
      alice.userId,
    ]);
  });

  it("ignores a membership of someone who is not in the room", async () => {
    backend.sendRTCMembership(alice);
    await settle();
    expect(slot.members$.value).toEqual([]);
  });

  it.each([MatrixRTCMode.Compatibility, MatrixRTCMode.Matrix_2_0])(
    "joins in %s mode and reaches connected",
    async (matrixRTCMode) => {
      const participation = await join(matrixRTCMode);
      expect(participation.state$.value).toEqual({ kind: "connected" });
      expect(participation.localMember$.value?.userId).toBe(backend.me.userId);
      expect(
        participation.localMember$.value?.tracks$.value?.map((t) => t.source),
      ).toEqual(["microphone", "camera"]);
      expect(backend.matrix.snapshot().delayed).toHaveLength(1);
    },
  );

  it("carries the media a remote member publishes", async () => {
    const participation = await join();
    backend.sendRTCMembership(alice);
    await settle();
    expect(participation.remoteMembers$.value).toEqual([]);

    backend.addRoomMember(bob);
    backend.sendRTCMembership(bob);
    await settle();
    const [member] = participation.remoteMembers$.value;
    expect(member.tracks$.value).toBeNull();

    backend.mediaBackend
      .remote(`${bob.userId}:${bob.deviceId}`)
      .publish("camera");
    backend.startScreenShare(bob);
    expect(member.tracks$.value?.map((track) => track.source)).toEqual([
      "camera",
      "screenShare",
      "screenShareAudio",
    ]);

    backend.mute(bob, "camera", true);
    expect(member.tracks$.value?.[0].muted$.value).toBe(true);

    backend.vanish(bob);
    expect(member.tracks$.value).toBeNull();
  });

  it("publishes the camera of someone who joined without one when it is turned on", async () => {
    const participation = await join();
    backend.joinCall(bob, { video: false });
    await settle();
    const [member] = participation.remoteMembers$.value;
    const sources = (): string[] | undefined =>
      member.tracks$.value?.map((track) => track.source);
    expect(sources()).toEqual(["microphone"]);

    backend.mute(bob, "camera", true);
    expect(sources()).toEqual(["microphone"]);

    backend.mute(bob, "camera", false);
    expect(sources()).toEqual(["microphone", "camera"]);
    expect(member.tracks$.value?.[1].muted$.value).toBe(false);

    backend.vanish(bob);
    backend.mute(bob, "camera", false);
    expect(member.tracks$.value).toBeNull();
  });

  it("hands cameras the available resolutions in turn, and changes them", async () => {
    await join();
    const { mediaBackend } = backend;
    const cameras = (): (Resolution | null | undefined)[] =>
      mediaBackend
        .snapshot()
        .remotes.map(
          ({ tracks }) =>
            tracks?.find((track) => track.source === "camera")?.resolution,
        );
    backend.joinCall(alice);
    backend.joinCall(bob);
    expect(cameras()).toEqual([RESOLUTIONS["720p"], RESOLUTIONS["720p"]]);

    mediaBackend.setResolutions([RESOLUTIONS["180p"], RESOLUTIONS.portrait]);
    expect(mediaBackend.snapshot().resolutions).toHaveLength(2);
    expect(new Set(cameras())).toEqual(
      new Set([RESOLUTIONS["180p"], RESOLUTIONS.portrait]),
    );

    mediaBackend
      .remote(`${bob.userId}:${bob.deviceId}`)
      .setResolution(RESOLUTIONS["1080p"]);
    expect(cameras()[1]).toEqual(RESOLUTIONS["1080p"]);

    backend.startScreenShare(alice);
    const [{ tracks }] = mediaBackend.snapshot().remotes;
    expect(tracks?.map((track) => track.resolution)).toEqual([
      null,
      expect.anything(),
      RESOLUTIONS["1080p"],
      null,
    ]);
  });

  it("makes the local camera a real one, driven by the call's own controls", async () => {
    const opened: (MediaStreamTrack & { id: string })[] = [];
    const getUserMedia = vi.fn(async ({ video }: MediaStreamConstraints) => {
      const constraints =
        video === true ? {} : (video as MediaTrackConstraints);
      const { exact = "default" } = (constraints.deviceId ?? {}) as {
        exact?: string;
      };
      const track = {
        id: exact,
        stop: vi.fn(),
        getSettings: () => ({ deviceId: exact }),
      } as unknown as MediaStreamTrack & { id: string };
      opened.push(track);
      return Promise.resolve({ getVideoTracks: () => [track] });
    });
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    vi.stubGlobal("MediaStream", class {});
    const { local, snapshot } = backend.mediaBackend;
    const drawn = (): boolean =>
      snapshot().local.tracks?.find((track) => track.source === "camera")
        ?.resolution !== null;
    const participation = await join();
    const camera = participation.localMember$.value?.tracks$.value?.find(
      (track) => track.source === "camera",
    );
    expect(drawn()).toBe(true);

    expect(await local.setRealCamera(true)).toBe(true);
    expect(snapshot().local.realCamera).toBe(true);
    expect(drawn()).toBe(false);
    expect(opened.map(({ id }) => id)).toEqual(["default"]);

    // The call's device switcher
    await camera?.setDevice("usb");
    expect(opened.map(({ id }) => id)).toEqual(["default", "usb"]);
    expect(opened[0].stop).toHaveBeenCalledOnce();
    await camera?.setDevice("usb");
    expect(getUserMedia).toHaveBeenCalledTimes(2);

    // The call's camera button: the device closes while it is off
    await camera?.setEnabled(false);
    expect(opened[1].stop).toHaveBeenCalledOnce();
    await camera?.setEnabled(true);
    expect(opened.map(({ id }) => id)).toEqual(["default", "usb", "usb"]);
    expect(drawn()).toBe(false);

    expect(await local.setRealCamera(false)).toBe(false);
    expect(opened[2].stop).toHaveBeenCalledOnce();
    expect(drawn()).toBe(true);
    vi.unstubAllGlobals();
  });

  it("keeps the camera drawn where the real one cannot be opened", async () => {
    const { local, snapshot } = backend.mediaBackend;
    // Before the call has a camera there is nothing to open yet
    expect(await local.setRealCamera(true)).toBe(true);
    await join();
    // No `navigator.mediaDevices` here at all
    expect(
      snapshot().local.tracks?.find((track) => track.source === "camera")
        ?.resolution,
    ).toEqual(RESOLUTIONS["720p"]);
    expect(await local.setRealCamera(true)).toBe(false);
  });

  it("runs the call's processor on the local camera and restarts it as the camera changes", async () => {
    const opened: MediaStreamTrack[] = [];
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: async ({ video }: MediaStreamConstraints) => {
          const { exact = "default" } = ((video as MediaTrackConstraints)
            .deviceId ?? {}) as { exact?: string };
          const track = {
            stop: vi.fn(),
            getSettings: () => ({ deviceId: exact }),
          } as unknown as MediaStreamTrack;
          opened.push(track);
          return Promise.resolve({ getVideoTracks: () => [track] });
        },
      },
    });
    vi.stubGlobal("MediaStream", class {});
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    const output = (): MediaStreamTrack =>
      ({ stop: vi.fn() }) as unknown as MediaStreamTrack;
    const blur = {
      name: "blur",
      init: vi.fn(async () => Promise.resolve(output())),
      restart: vi.fn(async () => Promise.resolve(output())),
      destroy: vi.fn(async () => Promise.resolve()),
    };
    const { local, snapshot } = backend.mediaBackend;
    const processor = (): string | null | undefined =>
      snapshot().local.tracks?.find((track) => track.source === "camera")
        ?.processor;
    const participation = await join();
    const camera = participation.localMember$.value?.tracks$.value?.find(
      (track): track is LocalVideoMediaTrack => track.source === "camera",
    );

    // Nothing to work on here: a drawn camera has no picture without a canvas
    await camera?.setProcessor(blur);
    expect(processor()).toBe("blur");
    expect(blur.init).not.toHaveBeenCalled();

    await local.setRealCamera(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(blur.init).toHaveBeenCalledExactlyOnceWith(
      opened[0],
      expect.any(HTMLVideoElement),
    );
    await camera?.setProcessor(blur);
    expect(blur.init).toHaveBeenCalledOnce();

    await camera?.setDevice("usb");
    await vi.advanceTimersByTimeAsync(0);
    expect(blur.restart).toHaveBeenLastCalledWith(
      opened[1],
      expect.any(HTMLVideoElement),
    );
    await camera?.setEnabled(false);
    await camera?.setEnabled(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(blur.restart).toHaveBeenLastCalledWith(
      opened[2],
      expect.any(HTMLVideoElement),
    );

    await camera?.setProcessor(undefined);
    expect(processor()).toBeNull();
    expect(blur.destroy).toHaveBeenCalledOnce();

    await camera?.setProcessor(blur);
    expect(blur.init).toHaveBeenCalledTimes(2);
    scope.end();
    await vi.advanceTimersByTimeAsync(0);
    expect(blur.destroy).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it("keeps the camera unprocessed where its processor cannot start", async () => {
    const track = { stop: vi.fn(), getSettings: () => ({}) };
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: async () =>
          Promise.resolve({ getVideoTracks: () => [track] }),
      },
    });
    vi.stubGlobal("MediaStream", class {});
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    const broken = {
      name: "broken",
      init: vi.fn(async () => Promise.reject(new Error("no GPU"))),
      restart: vi.fn(),
      destroy: vi.fn(),
    };
    const participation = await join();
    await backend.mediaBackend.local.setRealCamera(true);
    const camera = participation.localMember$.value?.tracks$.value?.find(
      (candidate): candidate is LocalVideoMediaTrack =>
        candidate.source === "camera",
    );

    await expect(camera?.setProcessor(broken)).rejects.toThrow("no GPU");
    expect(
      backend.mediaBackend
        .snapshot()
        .local.tracks?.find(({ source }) => source === "camera")?.processor,
    ).toBeNull();
    expect(broken.destroy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("drops the media connection and gets it back, under a participation that stays connected", async () => {
    const participation = await join();
    backend.dropMediaConnection(2000);
    // A media drop is the connection's to report, not the participation's
    expect(participation.state$.value).toEqual({ kind: "connected" });
    expect(backend.mediaBackend.snapshot().local.connectionState).toBe(
      MediaConnectionState.Reconnecting,
    );

    await vi.advanceTimersByTimeAsync(2000);
    expect(participation.state$.value).toEqual({ kind: "connected" });
    expect(backend.mediaBackend.snapshot().local.connectionState).toBe(
      MediaConnectionState.Connected,
    );
  });

  it("sends our delayed leave when it times out, and the call joins again", async () => {
    await join();
    const [{ delayId }] = backend.matrix.snapshot().delayed;

    backend.matrix.fireDelayedEvent(delayId);
    expect(backend.log.entries$.value.at(-1)).toMatchObject({
      origin: "remote",
      kind: "state",
    });

    // The membership manager notices and sends both events anew
    await vi.advanceTimersByTimeAsync(2000);
    expect(slot.members$.value.some((member) => member.local)).toBe(true);
    const [rescheduled] = backend.matrix.snapshot().delayed;
    expect(rescheduled.delayId).not.toBe(delayId);
  });

  it("logs what the call and the world did, in order", async () => {
    await join();
    backend.joinCall(alice);
    const entries = backend.log.entries$.value;
    expect(entries.some((e) => e.origin === "app" && e.kind === "state")).toBe(
      true,
    );
    expect(entries.at(-1)).toMatchObject({
      origin: "remote",
      summary: "Alice published camera",
    });
  });

  it("logs an upload, so that a test can tell there was none", async () => {
    const { content_uri: uri } = await backend.uploadContent(new Blob());
    expect(backend.log.entries$.value.at(-1)).toMatchObject({
      origin: "app",
      kind: "upload",
      summary: `Uploaded content as ${uri}`,
    });
  });
});

/** The session recalculates its memberships a promise later than the room changes. */
async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

async function join(
  matrixRTCMode = MatrixRTCMode.Compatibility,
): Promise<RTCParticipation> {
  const participation = slot.join({
    publish: [{ source: "microphone" }, { source: "camera" }],
    matrixRTCMode,
    mediaBackend: backend.mediaBackend.factory,
  });
  await vi.advanceTimersByTimeAsync(2000);
  return participation;
}
