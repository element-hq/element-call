/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type LocalVideoMediaTrack } from "@element-hq/matrixrtc-sdk";
import { BehaviorSubject, type Observable } from "rxjs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { nullHostBridge } from "../HostBridge";
import { backgroundEffect as backgroundEffectSetting } from "../settings";
import { type BackgroundEffectsState } from "../state/BackgroundEffects";
import { type Behavior, constant } from "../state/Behavior";
import type { DeviceLabel, MediaDevices } from "../state/MediaDevices";
import { MuteStates } from "../state/MuteStates";
import { shippedBackgrounds } from "../tracks/backgroundEffectCatalog";
import type * as BackgroundImages from "../tracks/backgroundImages";
import {
  type AddedBackground,
  addedBackgrounds,
  maxAddedBackgrounds,
  UnusableImage,
} from "../tracks/backgroundImages";
import {
  flushPromises,
  testScope,
  mockDevicePermission,
  mockMuteStates,
  mockMediaDevices,
  mockVideoTrack,
  withTestScheduler,
} from "../utils/test";
import {
  createAudioMenuViewModel,
  createCameraMenuViewModel,
  type MediaMenuViewModel,
} from "./MediaMenuViewModel";

const modernRouteMock = vi.hoisted(() => vi.fn(() => true));
vi.mock("@livekit/track-processors", () => ({
  supportsModernBackgroundProcessors: (): boolean => modernRouteMock(),
}));

const outputSelectionMock = vi.hoisted(() => vi.fn(() => true));
vi.mock("livekit-client", () => ({
  supportsAudioOutputSelection: (): boolean => outputSelectionMock(),
}));

const store = vi.hoisted(() => ({
  add: vi.fn<(file: Blob) => Promise<string>>(),
  remove: vi.fn<(id: string) => Promise<void>>(),
}));
vi.mock("../tracks/backgroundImages", async (original) => {
  const { BehaviorSubject } = await import("rxjs");
  return {
    ...(await original<typeof BackgroundImages>()),
    addedBackgrounds: {
      added$: new BehaviorSubject<AddedBackground[] | undefined>([]),
      add: store.add,
      remove: store.remove,
    },
  };
});

const added$ = addedBackgrounds.added$ as BehaviorSubject<
  AddedBackground[] | undefined
>;

const devices = mockMediaDevices({
  audioInput: {
    available$: constant(
      new Map<string, DeviceLabel>([
        ["mic1", { type: "number", number: 1 }],
        ["mic2", { type: "name", name: "Microphone 2" }],
      ]),
    ),
    selected$: constant(undefined),
    select: vi.fn(),
  },
  // As Safari: no outputs listed.
  audioOutput: {
    available$: constant(new Map<string, DeviceLabel>()),
    selected$: constant(undefined),
    select: vi.fn(),
  },
});

const yesNo = { y: true, n: false };
const reasons = {
  u: undefined,
  d: "permissionDenied",
  l: "lowBandwidthMode",
} as const;

/** The devices, with the app denied each device while its marbles say so. */
function withDenied({
  microphone$ = constant(false),
  camera$ = constant(false),
}: {
  microphone$?: Behavior<boolean>;
  camera$?: Behavior<boolean>;
}): MediaDevices {
  return mockMediaDevices({
    ...devices,
    permissions: {
      microphone: { ...mockDevicePermission(), denied$: microphone$ },
      camera: { ...mockDevicePermission(), denied$: camera$ },
    },
  });
}

function audioMenu(disableSwitcher = false): MediaMenuViewModel {
  return createAudioMenuViewModel(
    testScope(),
    mockMuteStates(),
    devices,
    constant(disableSwitcher),
  );
}

function cameraMenu({
  supported = true,
  disableSwitcher = false,
  pipeline$ = constant({ supported, processor: undefined }),
  camera$ = constant(null),
  lowBandwidthMode$ = constant(false),
}: {
  supported?: boolean;
  disableSwitcher?: boolean;
  pipeline$?: Observable<BackgroundEffectsState>;
  camera$?: Observable<LocalVideoMediaTrack | null>;
  lowBandwidthMode$?: Behavior<boolean>;
} = {}): MediaMenuViewModel {
  return createCameraMenuViewModel(
    testScope(),
    mockMuteStates(),
    devices,
    constant(disableSwitcher),
    pipeline$,
    camera$,
    lowBandwidthMode$,
  );
}

describe("createAudioMenuViewModel", () => {
  it("lists the devices, unless the switcher is withheld", () => {
    expect(audioMenu().options$.value).toEqual([
      { id: "mic1", label: { type: "number", number: 1 } },
      { id: "mic2", label: { type: "name", name: "Microphone 2" } },
    ]);
    expect(audioMenu(true).options$.value).toEqual([]);
  });

  it("lists no outputs as an empty list, which keeps the section", () => {
    expect(audioMenu().outputOptions$.value).toEqual([]);
  });

  it("is unavailable while the app may not use the microphone", () => {
    withTestScheduler(({ behavior, expectObservable, scope }) => {
      const menu = createAudioMenuViewModel(
        scope,
        mockMuteStates(),
        withDenied({ microphone$: behavior("nyn", yesNo) }),
        constant(false),
      );
      expectObservable(menu.unavailableReason$).toBe("udu", reasons);
      expectObservable(menu.openPermissionSettings$).toBe("u", reasons);
    });
  });

  it.each([true, false])(
    "offers to pick an output only where the platform can route to it (%s)",
    (canRoute) => {
      outputSelectionMock.mockReturnValue(canRoute);
      expect(audioMenu().selectOutput$.value !== undefined).toBe(canRoute);
    },
  );
});

describe("createCameraMenuViewModel", () => {
  afterEach(() => {
    backgroundEffectSetting.setValue("none");
    added$.next([]);
  });

  it("says the app may not use the camera, ahead of low bandwidth mode", () => {
    withTestScheduler(({ behavior, expectObservable, scope }) => {
      const menu = createCameraMenuViewModel(
        scope,
        mockMuteStates(),
        withDenied({ camera$: behavior("nyyn", yesNo) }),
        constant(false),
        constant({ supported: true, processor: undefined }),
        constant(null),
        behavior("nnyy", yesNo),
      );
      expectObservable(menu.unavailableReason$).toBe("ud-l", reasons);
    });
  });

  it("asks for the camera again where its refusal can be forgotten", async () => {
    const forgetRefusal = vi.fn();
    const withCamera = mockMediaDevices({
      ...devices,
      videoInput: {
        available$: constant(
          new Map<string, DeviceLabel>([
            ["cam1", { type: "number", number: 1 }],
          ]),
        ),
        selected$: constant(undefined),
        select: vi.fn(),
      },
      permissions: {
        microphone: mockDevicePermission(),
        camera: {
          ...mockDevicePermission(),
          denied$: constant(true),
          forgetRefusal$: constant(forgetRefusal),
        },
      },
    });
    const muteStates = new MuteStates(
      testScope(),
      withCamera,
      { audioEnabled: false, videoEnabled: false },
      nullHostBridge,
    );
    const menu = createCameraMenuViewModel(
      testScope(),
      muteStates,
      withCamera,
      constant(false),
      constant({ supported: true, processor: undefined }),
      constant(null),
      constant(false),
    );

    menu.askAgain$.value!();
    await flushPromises();
    expect(forgetRefusal).toHaveBeenCalled();
    expect(muteStates.video.enabled$.value).toBe(true);
  });

  it("does not ask again where the browser says the camera is refused", () => {
    expect(cameraMenu().askAgain$.value).toBeUndefined();
  });

  it("offers effects where they run, saying where they run slowly", () => {
    modernRouteMock.mockReturnValue(true);
    const vm = cameraMenu();
    expect(vm.selectBackgroundEffect$.value).toBeDefined();
    expect(vm.addBackgroundImage$.value).toBeDefined();
    expect(vm.backgroundEffectNotice$.value).toBeUndefined();

    modernRouteMock.mockReturnValue(false);
    const slow = cameraMenu();
    expect(slow.selectBackgroundEffect$.value).toBeDefined();
    expect(slow.backgroundEffectNotice$.value).toBe("slow");
    modernRouteMock.mockReturnValue(true);
  });

  it("offers nothing while the switcher is withheld", () => {
    const vm = cameraMenu({ disableSwitcher: true });
    expect(vm.options$.value).toEqual([]);
    expect(vm.selectBackgroundEffect$.value).toBeUndefined();
    expect(vm.backgroundEffectNotice$.value).toBe("unavailable");
  });

  it("offers nothing once the pipeline fails to build, keeping the choice", () => {
    backgroundEffectSetting.setValue("blur");
    const pipeline$ = new BehaviorSubject<BackgroundEffectsState>({
      supported: true,
      processor: undefined,
    });
    const vm = cameraMenu({ pipeline$ });
    expect(vm.backgroundEffect$.value).toBe("blur");

    pipeline$.next({ supported: false, processor: undefined });
    expect(vm.selectBackgroundEffect$.value).toBeUndefined();
    expect(vm.addBackgroundImage$.value).toBeUndefined();
    expect(vm.removeBackgroundEffect$.value).toBeUndefined();
    expect(vm.backgroundEffectNotice$.value).toBe("unavailable");
    expect(vm.backgroundEffect$.value).toBe("none");
    expect(backgroundEffectSetting.getValue()).toBe("blur");
  });

  it("saves the effect chosen, and none for one not on offer", () => {
    const vm = cameraMenu();
    vm.selectBackgroundEffect$.value!("image:arc");
    expect(vm.backgroundEffect$.value).toBe("image:arc");
    vm.selectBackgroundEffect$.value!("image:gone");
    expect(backgroundEffectSetting.getValue()).toBe("none");
  });

  it("offers every effect in order, the added ones removable", () => {
    added$.next([{ id: "mine", url: "blob:mine" }]);
    expect(cameraMenu().backgroundEffects$.value).toEqual([
      { id: "none", kind: "none", removable: false },
      { id: "blur", kind: "blur", removable: false },
      ...shippedBackgrounds.map((background) => ({
        id: `image:${background.id}`,
        kind: "image",
        imageUrl: background.imagePath,
        removable: false,
      })),
      {
        id: "added:mine",
        kind: "image",
        imageUrl: "blob:mine",
        removable: true,
      },
    ]);
  });

  it("passes on the wait for the first effect", () => {
    const pipeline$ = new BehaviorSubject<BackgroundEffectsState>({
      supported: true,
      processor: undefined,
      wait: "settling",
    });
    const vm = cameraMenu({ pipeline$ });
    expect(vm.backgroundEffectSettling$.value).toBe(true);
    pipeline$.next({ ...pipeline$.value, wait: undefined });
    expect(vm.backgroundEffectSettling$.value).toBe(false);
  });

  it("offers adding only below the limit", () => {
    const vm = cameraMenu();
    added$.next(
      Array.from({ length: maxAddedBackgrounds }, (_, i) => ({
        id: `${i}`,
        url: `blob:${i}`,
      })),
    );
    expect(vm.addBackgroundImage$.value).toBeUndefined();
    added$.next(added$.value!.slice(1));
    expect(vm.addBackgroundImage$.value).toBeDefined();
  });

  it("says why each refused file was refused", async () => {
    const vm = cameraMenu();
    store.add.mockRejectedValue(new UnusableImage("animated"));
    vm.addBackgroundImage$.value!(new File(["x"], "a.gif"));
    await flushPromises();
    expect(vm.backgroundImageRefusal$.value?.reason).toBe("animated");

    store.add.mockRejectedValue(new Error("quota"));
    vm.addBackgroundImage$.value!(new File(["x"], "b.png"));
    await flushPromises();
    expect(vm.backgroundImageRefusal$.value?.reason).toBe("not-kept");

    store.add.mockResolvedValue("kept");
    vm.addBackgroundImage$.value!(new File(["x"], "c.png"));
    await flushPromises();
    expect(vm.backgroundImageRefusal$.value).toBeUndefined();
  });

  it("drops a refusal once dismissed, and only that one", async () => {
    const vm = cameraMenu();
    store.add.mockRejectedValue(new UnusableImage("animated"));
    vm.addBackgroundImage$.value!(new File(["x"], "a.gif"));
    await flushPromises();
    const first = vm.backgroundImageRefusal$.value!;
    first.dismiss();
    expect(vm.backgroundImageRefusal$.value).toBeUndefined();

    // The same again is a refusal of its own, which the first can't dismiss.
    vm.addBackgroundImage$.value!(new File(["x"], "a.gif"));
    await flushPromises();
    expect(vm.backgroundImageRefusal$.value?.reason).toBe("animated");
    first.dismiss();
    expect(vm.backgroundImageRefusal$.value?.reason).toBe("animated");
  });

  it("never removes the selected background", () => {
    store.remove.mockResolvedValue();
    const vm = cameraMenu();
    backgroundEffectSetting.setValue("added:worn");
    vm.removeBackgroundEffect$.value!("added:worn");
    expect(store.remove).not.toHaveBeenCalled();
    vm.removeBackgroundEffect$.value!("added:spare");
    expect(store.remove).toHaveBeenCalledWith("spare");
  });

  it("previews the camera only while there is one and it is not muted", () => {
    const muted$ = new BehaviorSubject(false);
    const track = mockVideoTrack({ muted$ });
    const camera$ = new BehaviorSubject<LocalVideoMediaTrack | null>(track);
    const vm = cameraMenu({ camera$ });
    expect(vm.cameraTrack$.value).toBe(track);
    muted$.next(true);
    expect(vm.cameraTrack$.value).toBeNull();
    muted$.next(false);
    expect(vm.cameraTrack$.value).toBe(track);
    camera$.next(null);
    expect(vm.cameraTrack$.value).toBeNull();
  });
});
