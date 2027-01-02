/*
Copyright 2025 New Vector Ltd.
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type * as MatrixRTCSdk from "@element-hq/matrixrtc-sdk";
import {
  constant,
  MatrixRTCMode,
  type MediaBackendFactory,
  type RTCSlot,
} from "@element-hq/matrixrtc-sdk";
import { act, render, type RenderResult, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@vector-im/compound-web";
import { type MatrixClient } from "matrix-js-sdk";
import { BrowserRouter } from "react-router-dom";
import { BehaviorSubject, NEVER, Subject } from "rxjs";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockedFunction,
  vi,
} from "vitest";

import { AppBar } from "../AppBar";
import { E2eeType } from "../e2ee/e2eeType";
import { useRoomEncryptionSystem } from "../e2ee/sharedKeyManagement";
import { MediaDevicesContext } from "../MediaDevicesContext";
import { ReactionsSenderProvider } from "../reactions/useReactionsSender";
import { RootElementProvider } from "../RootElementContext";
import {
  type CallViewModel,
  type CallViewModelOptions,
} from "../state/CallViewModel/CallViewModel";
import { type MediaDevices as ECMediaDevices } from "../state/MediaDevices";
import {
  BackgroundEffectsProvider,
  createAppBackgroundEffects,
} from "../tracks/BackgroundEffectsContext";
import { MemberAudioRenderer } from "../tracks/MemberAudioRenderer";
import { getUrlParams } from "../UrlParams";
import {
  mockConfig,
  mockMediaDevices,
  mockMuteStates,
  mockRtcMembership,
  mockRTCSlot,
  mockRTCMember,
  testScope,
} from "../utils/test";
import { alice, local, aliceRtcMember } from "../utils/test-fixtures";
import {
  getBasicCallViewModelEnvironment,
  getBasicRTCSession,
} from "../utils/test-viewmodel";
import { initializeWidget } from "../widget";
import { ActiveCall, InCallView, rtcParticipationOptions } from "./InCallView";
import { type MatrixInfo } from "./VideoPreview";

initializeWidget();
vi.hoisted(
  () =>
    // Use globalThis rather than global because vite-plugin-node-polyfills seems
    // to rewrite global into an import which then interferes with vitest's hoisting
    // which runs before imports.
    (globalThis.ImageData = class MockImageData {
      public data: number[] = [];
    } as unknown as typeof ImageData),
);

vi.mock("../soundUtils");
vi.mock("../useAudioContext");
vi.mock("../tile/GridTile");
vi.mock("../tile/SpotlightTile");
vi.mock("../e2ee/sharedKeyManagement");
vi.mock("../tracks/MemberAudioRenderer");
vi.mock("../useMeasure", () => ({
  useMeasure: (): [() => void, object] => [(): void => {}, {}],
}));

const localRtcMember = mockRtcMembership("@carol:example.org", "CCCC");

const matrixInfo = {
  userId: "",
  displayName: "",
  avatarUrl: "",
  roomId: "",
  roomName: "",
  roomAvatar: null,
  e2eeSystem: { kind: E2eeType.NONE },
} satisfies MatrixInfo;

let useRoomEncryptionSystemMock: MockedFunction<typeof useRoomEncryptionSystem>;

// The view is what these tests are about, so the slot is a stand-in
function mockSlot(): RTCSlot {
  return mockRTCSlot(testScope(), {
    localMember$: constant(
      mockRTCMember(true, {
        membership: localRtcMember,
        tracks$: constant([]),
      }),
    ),
    remoteMembers$: constant([
      mockRTCMember(false, {
        membership: aliceRtcMember,
        tracks$: constant([]),
      }),
    ]),
  });
}

beforeEach(() => {
  vi.clearAllMocks();

  // MemberAudioRenderer is tested separately.
  (
    MemberAudioRenderer as MockedFunction<typeof MemberAudioRenderer>
  ).mockImplementation(() => <div>mocked: MemberAudioRenderer</div>);
  useRoomEncryptionSystemMock =
    useRoomEncryptionSystem as typeof useRoomEncryptionSystemMock;
  useRoomEncryptionSystemMock.mockReturnValue({ kind: E2eeType.NONE });
});
interface CreateInCallViewArgs {
  mediaDevices?: ECMediaDevices;
  callViewModelOptions?: Partial<CallViewModelOptions>;
  /** If true, wraps the rendered tree in an AppBar provider */
  withAppBar?: boolean;
  /** Stands in for the call's own announcements. */
  announcements$?: CallViewModel["announcements$"];
  /** Stands in for whether the call's reactions are unavailable. */
  reactionsUnavailable$?: CallViewModel["reactionsUnavailable$"];
}
function createInCallView(args: CreateInCallViewArgs = {}): RenderResult & {
  vm: CallViewModel;
  client: MatrixClient;
} {
  const mediaDevices = args.mediaDevices ?? mockMediaDevices({});
  const muteState = mockMuteStates();
  const { vm, footerVm, matrixRoom, client } = getBasicCallViewModelEnvironment(
    [local, alice],
    undefined,
    mediaDevices,
    args.callViewModelOptions,
  );

  const inCallView = (
    <InCallView
      muteStates={muteState}
      vm={{
        ...vm,
        announcements$: args.announcements$ ?? vm.announcements$,
        reactionsUnavailable$:
          args.reactionsUnavailable$ ?? vm.reactionsUnavailable$,
      }}
      footerVm={footerVm}
      matrixInfo={matrixInfo}
      matrixRoom={matrixRoom}
      onShareClick={null}
    />
  );

  const content = args.withAppBar ? <AppBar>{inCallView}</AppBar> : inCallView;

  const renderResult = render(
    <BrowserRouter>
      <MediaDevicesContext value={mediaDevices}>
        <ReactionsSenderProvider vm={vm} room={matrixRoom} client={client}>
          <TooltipProvider>{content}</TooltipProvider>
        </ReactionsSenderProvider>
      </MediaDevicesContext>
    </BrowserRouter>,
  );
  return {
    ...renderResult,
    vm,
    client,
  };
}

describe("InCallView", () => {
  describe("rendering", () => {
    it("renders", () => {
      const { container } = createInCallView();
      expect(container).toMatchSnapshot();
    });
  });

  describe("the camera shortcut in low bandwidth mode", () => {
    it("says why the camera stays off, as the camera button does", async () => {
      const user = userEvent.setup();
      const { container, vm } = createInCallView();
      act(() => vm.setLowBandwidth(true));

      await user.keyboard("v");

      const explanation =
        "You can't turn on your camera while low bandwidth mode is on. To turn it off, select Cancel.";
      const regions = [
        ...container.querySelectorAll('[aria-live="polite"]'),
      ].map((region) => region.textContent);
      expect(regions).toContain(explanation);
      // Said by the call, not by a tooltip that focus is not on
      expect(document.querySelector('[role="tooltip"]')).toBeNull();
    });
  });

  describe("the reaction shortcuts", () => {
    it.each(["1", "h"])(
      "on %s, say why reactions are unavailable rather than send one",
      async (key) => {
        const user = userEvent.setup();
        const { container, client } = createInCallView({
          reactionsUnavailable$: constant(true),
        });

        await user.keyboard(key);

        const regions = [
          ...container.querySelectorAll('[aria-live="polite"]'),
        ].map((region) => region.textContent);
        expect(regions).toContain("Emoji reactions unavailable");
        expect(client.sendEvent).not.toHaveBeenCalled();
      },
    );

    it.each(["1", "h"])(
      "on %s, send while reactions are available",
      async (key) => {
        const user = userEvent.setup();
        const { client } = createInCallView({
          reactionsUnavailable$: constant(false),
        });

        await user.keyboard(key);

        expect(client.sendEvent).toHaveBeenCalledOnce();
      },
    );
  });

  describe("the Low bandwidth mode indicator", () => {
    it("shows while the mode is on, and Cancel turns the mode off", async () => {
      const user = userEvent.setup();
      const { container, vm } = createInCallView();
      const cancel = (): HTMLElement | null =>
        screen.queryByRole("button", { name: "Cancel Low bandwidth mode" });
      expect(cancel()).toBeNull();

      act(() => vm.setLowBandwidth(true));
      const regions = [
        ...container.querySelectorAll('[aria-live="polite"]'),
      ].map((region) => region.textContent);
      expect(regions).toContain("Low bandwidth mode on");

      await user.click(cancel()!);
      expect(vm.lowBandwidth$.value).toBe(false);
      expect(cancel()).toBeNull();
    });
  });

  describe("the call's announcements", () => {
    const texts = {
      low_bandwidth_mode: "Low bandwidth mode on",
      poor_connection:
        "Your connection is poor. Low bandwidth mode can improve the call.",
      service_interruptions: "Some services are unavailable.",
    } as const;

    it.each(Object.keys(texts) as (keyof typeof texts)[])(
      "says %s in its own words, and nothing else",
      (announcement) => {
        const announcements$ = new Subject<keyof typeof texts>();
        const { container } = createInCallView({ announcements$ });

        act(() => announcements$.next(announcement));
        const regions = [
          ...container.querySelectorAll('[aria-live="polite"]'),
        ].map((region) => region.textContent);
        expect(regions).toContain(texts[announcement]);
        for (const other of Object.values(texts))
          if (other !== texts[announcement])
            expect(regions).not.toContain(other);
      },
    );
  });

  describe("audioOutputSwitcher", () => {
    it("is visible and can be clicked", async () => {
      const user = userEvent.setup();
      const switchFn = vi.fn();
      // Create mediaDevices with a speaker and an earpiece available,
      // with the speaker currently selected.
      // This is needed so that the audio switcher button is visible
      const available$ = new BehaviorSubject(
        new Map<string, { type: "speaker" } | { type: "earpiece" }>([
          ["speaker-id", { type: "speaker" }],
          ["earpiece-id", { type: "earpiece" }],
        ]),
      );
      const selected$ = new BehaviorSubject({
        id: "speaker-id",
        virtualEarpiece: false,
      });

      const mediaDevices = mockMediaDevices({
        audioOutput: {
          available$,
          selected$,
          select: switchFn,
        },
      });

      const { getByRole } = createInCallView({ mediaDevices });
      // The button should be visible. When current output is "speaker",
      const audioOutputBtn = getByRole("button", { name: "Loudspeaker" });
      expect(audioOutputBtn).toBeVisible();

      await user.click(audioOutputBtn);

      // Clicking the button should call select -> switchFn with the earpiece device id
      expect(switchFn).toHaveBeenCalledWith("earpiece-id");
    });
  });
});

// Media that opened nothing: the join captures as it always did
function fakeLocalMedia(): MatrixRTCSdk.LocalMedia {
  return {
    requests: [],
    tracks$: constant([]),
    capture: vi.fn(async () => Promise.resolve([])),
    release: vi.fn(),
    stop: vi.fn(),
    takeTracks: () => new Map(),
  };
}

function renderActiveCall(
  slot: RTCSlot,
  mediaBackend?: MediaBackendFactory,
): RenderResult {
  const { matrixRoom } = getBasicRTCSession([local, alice]);
  return render(
    <BrowserRouter>
      <MediaDevicesContext value={mockMediaDevices({})}>
        <BackgroundEffectsProvider
          effects={createAppBackgroundEffects(testScope())}
        >
          <TooltipProvider>
            <ActiveCall
              client={matrixRoom.client}
              slot={slot}
              mediaBackend={mediaBackend}
              sentCallNotification$={NEVER}
              matrixRoom={matrixRoom}
              muteStates={mockMuteStates()}
              matrixInfo={matrixInfo}
              onShareClick={null}
              e2eeSystem={{ kind: E2eeType.NONE }}
              media={fakeLocalMedia()}
              stickyEventsSupported
              onLeft={(): void => {}}
            />
          </TooltipProvider>
        </BackgroundEffectsProvider>
      </MediaDevicesContext>
    </BrowserRouter>,
  );
}

describe("rtcParticipationOptions", () => {
  const urlParams = getUrlParams("", "");
  afterEach(() => vi.restoreAllMocks());

  it("joins in Matrix 2.0 mode when the homeserver supports sticky events", () => {
    mockConfig({ matrix_rtc_mode: MatrixRTCMode.Matrix_2_0 });
    expect(rtcParticipationOptions(urlParams, true).matrixRTCMode).toBe(
      MatrixRTCMode.Matrix_2_0,
    );
  });

  it("falls back to compatibility mode when the homeserver lacks sticky events", () => {
    mockConfig({ matrix_rtc_mode: MatrixRTCMode.Matrix_2_0 });
    expect(rtcParticipationOptions(urlParams, false).matrixRTCMode).toBe(
      MatrixRTCMode.Compatibility,
    );
  });

  it("keeps compatibility mode when the homeserver lacks sticky events", () => {
    mockConfig({ matrix_rtc_mode: MatrixRTCMode.Compatibility });
    expect(rtcParticipationOptions(urlParams, false).matrixRTCMode).toBe(
      MatrixRTCMode.Compatibility,
    );
  });
});

describe("ActiveCall", () => {
  it("creates the view models and renders the call", async () => {
    const { findByTestId } = renderActiveCall(mockSlot());
    // Rendering at all proves ActiveCall created all of its view models
    expect(await findByTestId("incall_leave")).toBeVisible();
  });

  it("joins with the media backend it was given", async () => {
    const slot = mockSlot();
    const mediaBackend: MediaBackendFactory = vi.fn();
    const { findByTestId } = renderActiveCall(slot, mediaBackend);
    await findByTestId("incall_leave");
    expect(slot.join).toHaveBeenCalledWith(
      expect.objectContaining({ mediaBackend }),
    );
  });

  it("leaves the slot once gone, so that the next call can join it", async () => {
    const slot = mockSlot();
    const { findByTestId, unmount } = renderActiveCall(slot);
    await findByTestId("incall_leave");
    expect(slot.join).toHaveBeenCalled();
    const participation = slot.participation$.value!;
    expect(participation.leave).not.toHaveBeenCalled();

    unmount();
    expect(participation.leave).toHaveBeenCalled();
  });

  it("lays the call out for the size of its root element", async () => {
    // jsdom has no layout and no ResizeObserver: the root reports whatever
    // size we say, and the observer notifies whenever we tell it to
    let size = { width: 1000, height: 800 };
    const root = document.createElement("div");
    Object.defineProperty(root, "clientWidth", { get: () => size.width });
    Object.defineProperty(root, "clientHeight", { get: () => size.height });
    document.body.appendChild(root);

    const observers: (() => void)[] = [];
    const originalResizeObserver = window.ResizeObserver;
    window.ResizeObserver = class {
      public constructor(private readonly callback: ResizeObserverCallback) {}
      public observe(): void {
        observers.push(() => this.callback([], this as ResizeObserver));
      }
      public unobserve(): void {}
      public disconnect(): void {}
    } as unknown as typeof ResizeObserver;

    try {
      const mediaDevices = mockMediaDevices({});
      const { matrixRoom } = getBasicRTCSession([local, alice]);
      const { findByTestId, container } = render(
        <BrowserRouter>
          <RootElementProvider value={root}>
            <MediaDevicesContext value={mediaDevices}>
              <BackgroundEffectsProvider
                effects={createAppBackgroundEffects(testScope())}
              >
                <TooltipProvider>
                  <ActiveCall
                    client={matrixRoom.client}
                    slot={mockSlot()}
                    sentCallNotification$={NEVER}
                    matrixRoom={matrixRoom}
                    muteStates={mockMuteStates()}
                    matrixInfo={matrixInfo}
                    onShareClick={null}
                    e2eeSystem={{ kind: E2eeType.NONE }}
                    media={fakeLocalMedia()}
                    stickyEventsSupported
                    onLeft={(): void => {}}
                  />
                </TooltipProvider>
              </BackgroundEffectsProvider>
            </MediaDevicesContext>
          </RootElementProvider>
        </BrowserRouter>,
        { container: root },
      );
      await findByTestId("incall_leave");
      const call = container.querySelector("[data-layout]")!;
      expect(call.getAttribute("data-layout")).not.toBe("pip");

      // The host shrinks the container to a corner of its page. The window has
      // not changed at all — what matters is the element we were given.
      size = { width: 300, height: 300 };
      act(() => observers.forEach((notify) => notify()));
      expect(call.getAttribute("data-layout")).toBe("pip");

      size = { width: 1000, height: 800 };
      act(() => observers.forEach((notify) => notify()));
      expect(call.getAttribute("data-layout")).not.toBe("pip");
    } finally {
      window.ResizeObserver = originalResizeObserver;
      root.remove();
    }
  });
});
