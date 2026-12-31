/*
Copyright 2025 Element Creations Ltd.
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type LocalVideoMediaTrack,
  type ParticipationState,
  type RTCParticipation,
  type VideoProcessor,
} from "@element-hq/matrixrtc-sdk";
import {
  type CallMembership,
  type IRTCNotificationContent,
  MatrixRTCSessionEvent,
  RTC_CALL_INTENT_AUDIO,
} from "matrix-js-sdk/lib/matrixrtc";
import { deepCompare } from "matrix-js-sdk/lib/utils";
import {
  BehaviorSubject,
  combineLatest,
  debounceTime,
  distinctUntilChanged,
  map,
  NEVER,
  type Observable,
  switchMap,
} from "rxjs";
import { test, vi, onTestFinished, it, describe, expect } from "vitest";

import { MatrixRTCMode } from "../../config/ConfigOptions.ts";
import { GenericReaction } from "../../reactions/index.ts";
import { computeUrlParams } from "../../UrlParams.ts";
import { getValue } from "../../utils/observable.ts";
import {
  alice,
  aliceId,
  aliceParticipant,
  aliceRtcMember,
  aliceUserId,
  bob,
  bobId,
  bobRtcMember,
  local,
  localId,
  localRtcMember,
  localRtcMemberDevice2,
} from "../../utils/test-fixtures.ts";
import {
  mockMatrixRoomMember,
  mockMediaDevices,
  mockMuteStates,
  flushPromises,
  mockRemoteParticipant,
  withTestScheduler,
  mockRtcMembership,
  testScope,
} from "../../utils/test.ts";
import { initializeWidget } from "../../widget.ts";
import { type BackgroundEffectsState } from "../BackgroundEffects";
import { type Behavior, constant } from "../Behavior.ts";
import { type Layout } from "../layout-types.ts";
import { type MediaViewModel } from "../media/MediaViewModel.ts";
import { type UserMediaViewModel } from "../media/UserMediaViewModel.ts";
import {
  MediaDevices,
  type SelectedAudioOutputDevice,
} from "../MediaDevices.ts";
import { type Handler, MuteState } from "../MuteStates.ts";
import { ObservableScope } from "../ObservableScope.ts";
import {
  callViewModelOptionsFromParams,
  initialPublishRequests,
} from "./CallViewModel.ts";
import {
  localParticipant,
  type Participant,
  withCallViewModel as withCallViewModelInMode,
} from "./CallViewModelTestUtils.ts";

initializeWidget();

vi.mock("rxjs", async (importOriginal) => ({
  ...(await importOriginal()),
  // Disable interval Observables for the following tests since the test
  // scheduler will loop on them forever and never call the test 'done'
  interval: (): Observable<number> => NEVER,
}));

const getPlatform = vi.hoisted(() => vi.fn(() => "desktop"));
vi.mock("../../Platform", () => ({
  get platform(): string {
    return getPlatform();
  },
  isFirefox: (): boolean => false,
}));

const yesNo = {
  y: true,
  n: false,
};

const daveRtcMember = mockRtcMembership("@dave:example.org", "DDDD");

// const carol = local;

const dave = mockMatrixRoomMember(daveRtcMember, { rawDisplayName: "Dave" });

const daveId = `${dave.userId}:${daveRtcMember.deviceId}`;

const bobParticipant = mockRemoteParticipant({ identity: bobId });
const daveParticipant = mockRemoteParticipant({ identity: daveId });

export interface GridLayoutSummary {
  type: "grid";
  spotlight?: string[];
  grid: string[];
}

export interface SpotlightLandscapeLayoutSummary {
  type: "spotlight-landscape";
  spotlight: string[];
  grid: string[];
}

export interface SpotlightPortraitLayoutSummary {
  type: "spotlight-portrait";
  spotlight: string[];
  grid: string[];
}

export interface SpotlightExpandedLayoutSummary {
  type: "spotlight-expanded";
  spotlight: string[];
  pip?: string;
}

export interface OneOnOneLandscapeLayoutSummary {
  type: "one-on-one-desktop";
  spotlight: string;
  pip: string;
}

export interface OneOnOnePortraitLayoutSummary {
  type: "one-on-one-mobile";
  spotlight: string[];
  pip?: string;
  pipSize: "sm" | "lg";
}

export interface PipLayoutSummary {
  type: "pip";
  spotlight: string[];
}

export type LayoutSummary =
  | GridLayoutSummary
  | SpotlightLandscapeLayoutSummary
  | SpotlightPortraitLayoutSummary
  | SpotlightExpandedLayoutSummary
  | OneOnOneLandscapeLayoutSummary
  | OneOnOnePortraitLayoutSummary
  | PipLayoutSummary;

function summarizeLayout$(l$: Observable<Layout>): Observable<LayoutSummary> {
  return l$.pipe(
    switchMap((l) => {
      switch (l.type) {
        case "grid":
          return combineLatest(
            [
              l.spotlight?.vm.media$ ?? constant(undefined),
              ...l.grid.map((vm) => vm.media$),
            ],
            (spotlight, ...grid) => ({
              type: l.type,
              spotlight: spotlight?.map((vm) => vm.id),
              grid: grid.map((vm) => vm.id),
            }),
          );
        case "spotlight-landscape":
        case "spotlight-portrait":
          return combineLatest(
            [l.spotlight.vm.media$, ...l.grid.map((vm) => vm.media$)],
            (spotlight, ...grid) => ({
              type: l.type,
              spotlight: spotlight.map((vm) => vm.id),
              grid: grid.map((vm) => vm.id),
            }),
          );
        case "spotlight-expanded":
          return combineLatest(
            [l.spotlight.media$, l.pip?.vm.media$ ?? constant(undefined)],
            (spotlight, pip) => ({
              type: l.type,
              spotlight: spotlight.map((vm) => vm.id),
              pip: pip?.id,
            }),
          );
        case "one-on-one-desktop":
          return combineLatest(
            [l.spotlight.media$, l.pip.vm.media$],
            (spotlight, pip) => ({
              type: l.type,
              spotlight: spotlight.id,
              pip: pip.id,
            }),
          );
        case "one-on-one-mobile":
          return combineLatest(
            [
              l.spotlight.media$,
              l.pip?.vm.media$ ?? constant(undefined),
              l.pip?.size$ ?? constant(undefined),
            ],
            (spotlight, pip, pipSize) => ({
              type: l.type,
              spotlight: spotlight.map((vm) => vm.id),
              pip: pip?.id,
              pipSize,
            }),
          );
        case "pip":
          return l.spotlight.media$.pipe(
            map((spotlight) => ({
              type: l.type,
              spotlight: spotlight.map((vm) => vm.id),
            })),
          );
      }
    }),
    // Sometimes there can be multiple (synchronous) updates per frame. We only
    // care about the most recent value for each time step, so discard these
    // extra values.
    debounceTime(0),
    distinctUntilChanged(deepCompare),
  );
}

/** The user media of the grid tile with this ID, as the grid changes. */
function gridMedia$(
  layout$: Observable<Layout>,
  id: string,
): Observable<UserMediaViewModel | undefined> {
  return layout$.pipe(
    switchMap((layout) =>
      "grid" in layout && layout.grid.length > 0
        ? combineLatest(layout.grid.map((tile) => tile.media$))
        : NEVER,
    ),
    map((media) =>
      media.find(
        (m): m is UserMediaViewModel => m.id === id && m.type === "user",
      ),
    ),
  );
}

function mockRingEvent(
  eventId: string,
  lifetimeMs: number | undefined,
  sender = local.userId,
): { event_id: string } & IRTCNotificationContent {
  return {
    event_id: eventId,
    ...(lifetimeMs === undefined ? {} : { lifetime: lifetimeMs }),
    notification_type: "ring",
    sender,
  } as unknown as { event_id: string } & IRTCNotificationContent;
}

const modes = [[MatrixRTCMode.Compatibility], [MatrixRTCMode.Matrix_2_0]];

describe.each(modes)("CallViewModel (%s mode)", (mode) => {
  const withCallViewModel = withCallViewModelInMode(mode);

  /** Media devices whose audio output the test selects. */
  const withAudioOutput = (): {
    mediaDevices: MediaDevices;
    selected$: BehaviorSubject<SelectedAudioOutputDevice | undefined>;
  } => {
    const selected$ = new BehaviorSubject<
      SelectedAudioOutputDevice | undefined
    >(undefined);
    const mediaDevices = mockMediaDevices({
      audioOutput: {
        available$: constant(new Map()),
        selected$,
        select: vi.fn(),
      },
    });
    return { mediaDevices, selected$ };
  };

  test("the selected audio output is handed to the client as it changes", () => {
    const { mediaDevices, selected$ } = withAudioOutput();
    withCallViewModel(
      { mediaDevices },
      (_vm, _session, { rtcParticipation: participation }) => {
        // Nothing selected yet, so the browser's choice stands
        expect(participation.setAudioOutputDeviceId).not.toHaveBeenCalled();
        selected$.next({ id: "speaker", virtualEarpiece: false });
        expect(participation.setAudioOutputDeviceId).toHaveBeenCalledWith(
          "speaker",
        );
        selected$.next({ id: "headphones", virtualEarpiece: false });
        expect(participation.setAudioOutputDeviceId).toHaveBeenLastCalledWith(
          "headphones",
        );
        expect(participation.setAudioOutputDeviceId).toHaveBeenCalledTimes(2);
      },
    );
  });

  test("a host that controls the audio devices keeps the output from the client", () => {
    const { mediaDevices, selected$ } = withAudioOutput();
    withCallViewModel(
      { mediaDevices },
      (_vm, _session, { rtcParticipation: participation }) => {
        selected$.next({ id: "earpiece", virtualEarpiece: true });
        expect(participation.setAudioOutputDeviceId).not.toHaveBeenCalled();
      },
      { controlledAudioDevices: true },
    );
  });

  test("participants are retained during a focus switch", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      // Participants disappear on frame 2 and come back on frame 3
      const participantInputMarbles = "a-ba";
      // Start switching focus on frame 1 and reconnect on frame 3
      const connectionInputMarbles = " cs-c";
      // The visible participants should remain the same throughout the switch
      const expectedLayoutMarbles = "  a";

      withCallViewModel(
        {
          remoteParticipants$: behavior(participantInputMarbles, {
            a: [aliceParticipant, bobParticipant],
            b: [],
          }),
          rtcMembers$: constant([localRtcMember, aliceRtcMember, bobRtcMember]),
          connected$: behavior(connectionInputMarbles, { c: true, s: false }),
        },
        (vm) => {
          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                type: "grid",
                spotlight: undefined,
                grid: [`${localId}:0`, `${aliceId}:0`, `${bobId}:0`],
              },
            },
          );
        },
      );
    });
  });

  test("the local media is reconnecting while our connection is down", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      // The connection drops on frame 1 and comes back on frame 3
      const connectionInputMarbles = " cs-c";
      const expectedReconnectingMarbles = "ny-n";

      withCallViewModel(
        {
          rtcMembers$: constant([localRtcMember]),
          connected$: behavior(connectionInputMarbles, { c: true, s: false }),
        },
        (vm) => {
          expectObservable(
            vm.layout$.pipe(
              switchMap((l) => (l.type === "grid" ? l.grid[0].media$ : NEVER)),
              switchMap((media) =>
                media.type === "user" && media.local
                  ? media.reconnectingReason$
                  : NEVER,
              ),
              distinctUntilChanged(),
            ),
          ).toBe(expectedReconnectingMarbles, { n: null, y: "livekit" });
        },
      );
    });
  });

  test("remote screen sharing activates spotlight layout", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      // Start with no screen shares, then have Alice and Bob share their screens,
      // then return to no screen shares, then have just Alice share for a bit
      const aliceSharingInputMarbles = "   ny-n--yn";
      const bobSharingInputMarbles = "     n-y-n---";
      // While there are no screen shares, switch to spotlight manually, and then
      // switch back to grid at the end
      const modeInputMarbles = "           -----s--g";
      // We should automatically enter spotlight for the first round of screen
      // sharing, then return to grid, then manually go into spotlight, and
      // remain in spotlight until we manually go back to grid
      const expectedLayoutMarbles = "      abcdaefeg";
      const expectedShowSpeakingMarbles = "y----nyny";
      withCallViewModel(
        {
          remoteParticipants$: constant([aliceParticipant, bobParticipant]),
          rtcMembers$: constant([localRtcMember, aliceRtcMember, bobRtcMember]),
          sharingScreen: new Map([
            [aliceParticipant, behavior(aliceSharingInputMarbles, yesNo)],
            [bobParticipant, behavior(bobSharingInputMarbles, yesNo)],
          ]),
        },
        (vm) => {
          schedule(modeInputMarbles, {
            s: () => vm.layoutSwitchVm$.value!.setLayout("spotlight"),
            g: () => vm.layoutSwitchVm$.value!.setLayout("grid"),
          });

          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                type: "grid",
                spotlight: undefined,
                grid: [`${localId}:0`, `${aliceId}:0`, `${bobId}:0`],
              },
              b: {
                type: "spotlight-landscape",
                spotlight: [`${aliceId}:0:screen-share`],
                grid: [`${localId}:0`, `${aliceId}:0`, `${bobId}:0`],
              },
              c: {
                type: "spotlight-landscape",
                spotlight: [
                  `${aliceId}:0:screen-share`,
                  `${bobId}:0:screen-share`,
                ],
                grid: [`${localId}:0`, `${aliceId}:0`, `${bobId}:0`],
              },
              d: {
                type: "spotlight-landscape",
                spotlight: [`${bobId}:0:screen-share`],
                grid: [`${localId}:0`, `${aliceId}:0`, `${bobId}:0`],
              },
              e: {
                type: "spotlight-landscape",
                spotlight: [`${aliceId}:0`],
                grid: [`${localId}:0`, `${bobId}:0`],
              },
              f: {
                type: "spotlight-landscape",
                spotlight: [`${aliceId}:0:screen-share`],
                grid: [`${localId}:0`, `${bobId}:0`, `${aliceId}:0`],
              },
              g: {
                type: "grid",
                spotlight: undefined,
                grid: [`${localId}:0`, `${bobId}:0`, `${aliceId}:0`],
              },
            },
          );
          expectObservable(vm.showSpeakingIndicators$).toBe(
            expectedShowSpeakingMarbles,
            yesNo,
          );
        },
      );
    });
  });

  test("local screen sharing stays in grid layout", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      // Local participant shares their screen, then stops sharing
      const sharingInputMarbles = "  nyn";
      // Layout should show the screen share but stay in type: "grid"
      const expectedLayoutMarbles = "aba";
      withCallViewModel(
        {
          remoteParticipants$: constant([aliceParticipant, bobParticipant]),
          rtcMembers$: constant([localRtcMember, aliceRtcMember, bobRtcMember]),
          sharingScreen: new Map([
            [localParticipant, behavior(sharingInputMarbles, yesNo)],
          ]),
        },
        (vm) => {
          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                type: "grid",
                spotlight: undefined,
                grid: [`${localId}:0`, `${aliceId}:0`, `${bobId}:0`],
              },
              b: {
                type: "grid",
                spotlight: [`${localId}:0:screen-share`],
                grid: [`${localId}:0`, `${aliceId}:0`, `${bobId}:0`],
              },
            },
          );
        },
      );
    });
  });

  test("local screen sharing in one-on-one call activates grid layout", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      // Local participant shares their screen, then stops sharing
      const sharingInputMarbles = "  nyn";
      // Layout should switch to grid layout then back to one-on-one layout
      const expectedLayoutMarbles = "aba";
      withCallViewModel(
        {
          remoteParticipants$: constant([aliceParticipant]),
          rtcMembers$: constant([localRtcMember, aliceRtcMember]),
          sharingScreen: new Map([
            [localParticipant, behavior(sharingInputMarbles, yesNo)],
          ]),
        },
        (vm) => {
          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                type: "one-on-one-desktop",
                pip: `${localId}:0`,
                spotlight: `${aliceId}:0`,
              },
              b: {
                type: "grid",
                spotlight: [`${localId}:0:screen-share`],
                grid: [`${localId}:0`, `${aliceId}:0`],
              },
            },
          );
        },
      );
    });
  });

  test("one-on-one mobile layout shows local tile when video is enabled", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      // Local participant enables their video, then disables it
      const videoInputMarbles = "    ny--n";
      // While tile is shown, tap the screen twice
      const tapScreenInputMarbles = "--aa-";
      // Layout should show local tile, make it small, enlarge it again, then hide it
      const expectedLayoutMarbles = "abcba";

      withCallViewModel(
        {
          remoteParticipants$: constant([aliceParticipant]),
          roomMembers: [local, alice],
          rtcMembers$: constant([localRtcMember, aliceRtcMember]),
          videoEnabled: new Map([
            [localParticipant, behavior(videoInputMarbles, yesNo)],
          ]),
          viewSize$: constant({ width: 380, height: 700 }), // Mobile phone in portrait
        },
        (vm) => {
          schedule(tapScreenInputMarbles, { a: () => vm.tapScreen() });

          expectObservable(vm.edgeToEdge$).toBe("y", yesNo); // Edge-to-edge-layout
          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                type: "one-on-one-mobile",
                spotlight: [`${aliceId}:0`],
                pip: undefined,
                pipSize: undefined,
              },
              b: {
                type: "one-on-one-mobile",
                spotlight: [`${aliceId}:0`],
                pip: `${localId}:0`,
                pipSize: "lg",
              },
              c: {
                type: "one-on-one-mobile",
                spotlight: [`${aliceId}:0`],
                pip: `${localId}:0`,
                pipSize: "sm",
              },
            },
          );
        },
      );
    });
  });

  test("one-on-one mobile layout shows name tags in room with 3 members", () => {
    withTestScheduler(({ expectObservable }) => {
      withCallViewModel(
        {
          remoteParticipants$: constant([aliceParticipant]),
          // Both Alice and Bob are with us in the room
          roomMembers: [local, alice, bob],
          rtcMembers$: constant([localRtcMember, aliceRtcMember]),
          viewSize$: constant({ width: 380, height: 700 }), // Mobile phone
        },
        (vm) => {
          // Uses one-on-one mobile layout
          expectObservable(summarizeLayout$(vm.layout$)).toBe("a", {
            a: {
              type: "one-on-one-mobile",
              spotlight: [`${aliceId}:0`],
              pip: undefined,
              pipSize: undefined,
            },
          });
          // It wouldn't be clear whether Alice or Bob is the remote video tile,
          // so the interface must put a name tag on it
          expectObservable(vm.showNameTags$).toBe("y", yesNo);
        },
      );
    });
  });

  test("one-on-one mobile layout hides name tags in room with 2 members and a bot", () => {
    withTestScheduler(({ expectObservable }) => {
      withCallViewModel(
        {
          remoteParticipants$: constant([aliceParticipant]),
          roomMembers: [local, alice, bob],
          functionalMembers: [bob.userId],
          rtcMembers$: constant([localRtcMember, aliceRtcMember]),
          viewSize$: constant({ width: 380, height: 700 }), // Mobile phone
        },
        (vm) => {
          expectObservable(summarizeLayout$(vm.layout$)).toBe("a", {
            a: {
              type: "one-on-one-mobile",
              spotlight: [`${aliceId}:0`],
              pip: undefined,
              pipSize: undefined,
            },
          });
          // Bob is a bot, so the room is still a DM with Alice
          expectObservable(vm.showNameTags$).toBe("n", yesNo);
        },
      );
    });
  });

  test("one-on-one mobile layout shows name tags when a bot is in the call", () => {
    withTestScheduler(({ expectObservable }) => {
      withCallViewModel(
        {
          remoteParticipants$: constant([bobParticipant]),
          roomMembers: [local, alice, bob],
          functionalMembers: [bob.userId],
          rtcMembers$: constant([localRtcMember, bobRtcMember]),
          viewSize$: constant({ width: 380, height: 700 }), // Mobile phone
        },
        (vm) => {
          expectObservable(summarizeLayout$(vm.layout$)).toBe("a", {
            a: {
              type: "one-on-one-mobile",
              spotlight: [`${bobId}:0`],
              pip: undefined,
              pipSize: undefined,
            },
          });
          // The remote tile is the bot's media, which must never go unlabelled
          expectObservable(vm.showNameTags$).toBe("y", yesNo);
        },
      );
    });
  });

  test("landscape mobile layouts show screen shares and group call participants", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      // Starts as a one-on-one call, then Alice shares her screen, then Bob
      // joins, and finally Alice stops sharing her screen
      const participantInputMarbles = "    a--b";
      const aliceSharingInputMarbles = "   ny-n";
      // Starts in one-on-one mobile layout, then goes to spotlight layout for
      // the screen sharing and group call cases
      const expectedLayoutMarbles = "      ab-c";
      // Whether the layout switch is visible. It should be hidden while in
      // one-on-one layout.
      const expectedLayoutSwitchMarbles = "ny--";

      withCallViewModel(
        {
          remoteParticipants$: behavior(participantInputMarbles, {
            a: [aliceParticipant],
            b: [aliceParticipant, bobParticipant],
          }),
          roomMembers: [local, alice, bob],
          rtcMembers$: behavior(participantInputMarbles, {
            a: [localRtcMember, aliceRtcMember],
            b: [localRtcMember, aliceRtcMember, bobRtcMember],
          }),
          sharingScreen: new Map([
            [aliceParticipant, behavior(aliceSharingInputMarbles, yesNo)],
          ]),
          viewSize$: constant({ width: 700, height: 380 }), // Mobile phone in landscape
        },
        (vm) => {
          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                type: "one-on-one-mobile",
                spotlight: [`${aliceId}:0`],
                pip: undefined,
                pipSize: undefined,
              },
              b: {
                type: "spotlight-landscape",
                spotlight: [`${aliceId}:0:screen-share`],
                grid: [`${localId}:0`, `${aliceId}:0`],
              },
              c: {
                type: "spotlight-landscape",
                spotlight: [`${aliceId}:0`],
                grid: [`${localId}:0`, `${bobId}:0`],
              },
            },
          );
          expectObservable(
            vm.layoutSwitchVm$.pipe(map((vm) => vm !== undefined)),
          ).toBe(expectedLayoutSwitchMarbles, yesNo);
        },
      );
    });
  });

  test("participants stay in the same order unless to appear/disappear", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      const visibilityInputMarbles = "a";
      // First Bob speaks, then Dave, then Alice
      const aSpeakingInputMarbles = " n- 1998ms - 1999ms y";
      const bSpeakingInputMarbles = " ny 1998ms n 1999ms -";
      const dSpeakingInputMarbles = " n- 1998ms y 1999ms n";
      // Nothing should change when Bob speaks, because Bob is already on screen.
      // When Dave speaks he should switch with Alice because she's the one who
      // hasn't spoken at all. Then when Alice speaks, she should return to her
      // place at the top.
      const expectedLayoutMarbles = " a  1999ms b 1999ms a 57999ms c 1999ms a";

      withCallViewModel(
        {
          remoteParticipants$: constant([
            aliceParticipant,
            bobParticipant,
            daveParticipant,
          ]),
          rtcMembers$: constant([
            localRtcMember,
            aliceRtcMember,
            bobRtcMember,
            daveRtcMember,
          ]),
          speaking: new Map([
            [aliceParticipant, behavior(aSpeakingInputMarbles, yesNo)],
            [bobParticipant, behavior(bSpeakingInputMarbles, yesNo)],
            [daveParticipant, behavior(dSpeakingInputMarbles, yesNo)],
          ]),
        },
        (vm) => {
          schedule(visibilityInputMarbles, {
            a: () => {
              // We imagine that only three tiles (the first three) will be visible
              // on screen at a time
              vm.layout$.subscribe((layout) => {
                if (layout.type === "grid") layout.setVisibleTiles(3);
              });
            },
          });

          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                type: "grid",
                spotlight: undefined,
                grid: [
                  `${localId}:0`,
                  `${aliceId}:0`,
                  `${bobId}:0`,
                  `${daveId}:0`,
                ],
              },
              b: {
                type: "grid",
                spotlight: undefined,
                grid: [
                  `${localId}:0`,
                  `${daveId}:0`,
                  `${bobId}:0`,
                  `${aliceId}:0`,
                ],
              },
              c: {
                type: "grid",
                spotlight: undefined,
                grid: [
                  `${localId}:0`,
                  `${aliceId}:0`,
                  `${daveId}:0`,
                  `${bobId}:0`,
                ],
              },
            },
          );
        },
      );
    });
  });

  test("participants adjust order when space becomes constrained", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      // Start with all tiles on screen then shrink to 3
      const visibilityInputMarbles = "a-b";
      // Bob and Dave speak
      const bSpeakingInputMarbles = " ny";
      const dSpeakingInputMarbles = " ny";
      // Nothing should change when Bob or Dave initially speak, because they are
      // on screen. When the screen becomes smaller Alice should move off screen
      // to make way for the speakers (specifically, she should swap with Dave).
      const expectedLayoutMarbles = " a-b";

      withCallViewModel(
        {
          remoteParticipants$: constant([
            aliceParticipant,
            bobParticipant,
            daveParticipant,
          ]),
          rtcMembers$: constant([
            localRtcMember,
            aliceRtcMember,
            bobRtcMember,
            daveRtcMember,
          ]),
          speaking: new Map([
            [bobParticipant, behavior(bSpeakingInputMarbles, yesNo)],
            [daveParticipant, behavior(dSpeakingInputMarbles, yesNo)],
          ]),
        },
        (vm) => {
          let setVisibleTiles: ((value: number) => void) | null = null;
          vm.layout$.subscribe((layout) => {
            if (layout.type === "grid")
              setVisibleTiles = layout.setVisibleTiles;
          });
          schedule(visibilityInputMarbles, {
            a: () => setVisibleTiles!(Infinity),
            b: () => setVisibleTiles!(3),
          });

          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                type: "grid",
                spotlight: undefined,
                grid: [
                  `${localId}:0`,
                  `${aliceId}:0`,
                  `${bobId}:0`,
                  `${daveId}:0`,
                ],
              },
              b: {
                type: "grid",
                spotlight: undefined,
                grid: [
                  `${localId}:0`,
                  `${daveId}:0`,
                  `${bobId}:0`,
                  `${aliceId}:0`,
                ],
              },
            },
          );
        },
      );
    });
  });

  test("layout reacts to window size", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      const viewSizeInputMarbles = "abc";
      const expectedLayoutMarbles = " abc";
      withCallViewModel(
        {
          remoteParticipants$: constant([aliceParticipant]),
          rtcMembers$: constant([localRtcMember, aliceRtcMember]),
          viewSize$: behavior(viewSizeInputMarbles, {
            a: { width: 380, height: 700 }, // Start very narrow, like a phone
            b: { width: 1000, height: 800 }, // Go to normal desktop window size
            c: { width: 200, height: 180 }, // Go to PiP size
          }),
        },
        (vm) => {
          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                // This is the expected one-on-one layout for a narrow window
                type: "one-on-one-mobile",
                spotlight: [`${aliceId}:0`],
                pip: undefined,
                pipSize: undefined,
              },
              b: {
                // In a larger window, expect the one-on-one desktop layout
                type: "one-on-one-desktop",
                pip: `${localId}:0`,
                spotlight: `${aliceId}:0`,
              },
              c: {
                // In a PiP-sized window, we of course expect a PiP layout
                type: "pip",
                spotlight: [`${aliceId}:0`],
              },
            },
          );
        },
      );
    });
  });

  test("spotlight speakers swap places", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      // Go immediately into spotlight mode for the test
      const modeInputMarbles = "     s";
      // First Bob speaks, then Dave, then Alice
      const aSpeakingInputMarbles = "n--y";
      const bSpeakingInputMarbles = "nyn";
      const dSpeakingInputMarbles = "n-yn";
      // Alice should start in the spotlight, then Bob, then Dave, then Alice
      // again. However, the positions of Dave and Bob in the grid should be
      // reversed by the end because they've been swapped in and out of the
      // spotlight.
      const expectedLayoutMarbles = "abcd";

      withCallViewModel(
        {
          remoteParticipants$: constant([
            aliceParticipant,
            bobParticipant,
            daveParticipant,
          ]),
          rtcMembers$: constant([
            localRtcMember,
            aliceRtcMember,
            bobRtcMember,
            daveRtcMember,
          ]),
          speaking: new Map([
            [aliceParticipant, behavior(aSpeakingInputMarbles, yesNo)],
            [bobParticipant, behavior(bSpeakingInputMarbles, yesNo)],
            [daveParticipant, behavior(dSpeakingInputMarbles, yesNo)],
          ]),
        },
        (vm) => {
          schedule(modeInputMarbles, {
            s: () => vm.layoutSwitchVm$.value!.setLayout("spotlight"),
          });

          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                type: "spotlight-landscape",
                spotlight: [`${aliceId}:0`],
                grid: [`${localId}:0`, `${bobId}:0`, `${daveId}:0`],
              },
              b: {
                type: "spotlight-landscape",
                spotlight: [`${bobId}:0`],
                grid: [`${localId}:0`, `${aliceId}:0`, `${daveId}:0`],
              },
              c: {
                type: "spotlight-landscape",
                spotlight: [`${daveId}:0`],
                grid: [`${localId}:0`, `${aliceId}:0`, `${bobId}:0`],
              },
              d: {
                type: "spotlight-landscape",
                spotlight: [`${aliceId}:0`],
                grid: [`${localId}:0`, `${daveId}:0`, `${bobId}:0`],
              },
            },
          );

          // While we expect the media on tiles to change, layout$ itself should
          // *never* meaningfully change. That is, we expect there to be no layout
          // shifts as the spotlight speaker changes; instead, the same tiles
          // should be reused for the whole duration of the test and simply have
          // their media swapped out. This is meaningful for keeping the interface
          // not too visually distracting during back-and-forth conversations,
          // while still animating tiles to express people joining, leaving, etc.
          expectObservable(
            vm.layout$.pipe(
              distinctUntilChanged(deepCompare),
              debounceTime(0),
              map(() => "x"),
            ),
          ).toBe("x"); // Expect just one emission
        },
      );
    });
  });

  test("layout enters picture-in-picture mode when requested", () => {
    withTestScheduler(({ schedule, expectObservable }) => {
      // Enable then disable picture-in-picture
      const pipControlInputMarbles = "-ed";
      // Should go into picture-in-picture layout then back to grid
      const expectedLayoutMarbles = " aba";

      withCallViewModel(
        {
          remoteParticipants$: constant([aliceParticipant, bobParticipant]),
          rtcMembers$: constant([localRtcMember, aliceRtcMember, bobRtcMember]),
        },
        (vm) => {
          schedule(pipControlInputMarbles, {
            e: () => window.controls.enablePip(),
            d: () => window.controls.disablePip(),
          });

          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                type: "grid",
                spotlight: undefined,
                grid: [`${localId}:0`, `${aliceId}:0`, `${bobId}:0`],
              },
              b: {
                type: "pip",
                spotlight: [`${aliceId}:0`],
              },
            },
          );
        },
      );
    });
  });

  // Test cases for footer visibility in PIP mode across different platforms
  const PIP_FOOTER_VISIBILITY_TEST_CASES: Array<{
    platform: "ios" | "android" | "desktop";
    expectedMarbles: string;
    description: string;
  }> = [
    {
      platform: "ios",
      expectedMarbles: "tf",
      description: "hidden on iOS",
    },
    {
      platform: "android",
      expectedMarbles: "tf",
      description: "hidden on Android",
    },
    {
      platform: "desktop",
      expectedMarbles: "t",
      description: "visible on desktop",
    },
  ];

  it.each(PIP_FOOTER_VISIBILITY_TEST_CASES)(
    "footer is $description in PIP mode",
    ({ platform: testPlatform, expectedMarbles }) => {
      withTestScheduler(({ schedule, expectObservable }) => {
        // Set platform for this test case
        getPlatform.mockReturnValue(testPlatform);

        // Enable PIP mode after initial render
        const pipControlInputMarbles = "-e";

        withCallViewModel(
          {
            remoteParticipants$: constant([aliceParticipant]),
            rtcMembers$: constant([localRtcMember, aliceRtcMember]),
          },
          (vm) => {
            schedule(pipControlInputMarbles, {
              e: () => window.controls.enablePip(),
            });

            expectObservable(vm.showFooter$).toBe(expectedMarbles, {
              t: true,
              f: false,
            });
          },
        );
      });
    },
  );

  // TODO add media to lk mocks
  test("onPipMediaOrientationUpdate is called with the spotlight media orientation", () => {
    // Set the spy before creating the view model so the initial call is captured
    const onPipMediaOrientationUpdate = vi.fn();
    window.controls.onPipMediaOrientationUpdate = onPipMediaOrientationUpdate;
    onTestFinished(() => {
      window.controls.onPipMediaOrientationUpdate = undefined;
    });

    withTestScheduler(({ behavior }) => {
      // Alice starts as a regular participant, then shares her screen, then stops
      const aliceSharingInputMarbles = "nyn";

      withCallViewModel(
        {
          remoteParticipants$: constant([aliceParticipant]),
          rtcMembers$: constant([localRtcMember, aliceRtcMember]),
          sharingScreen: new Map([
            [aliceParticipant, behavior(aliceSharingInputMarbles, yesNo)],
          ]),
        },
        () => {},
      );
    });

    // Should be called exactly 3 times:
    // 1. Initially with "portrait" (Alice is in spotlight as a user, default portrait orientation)
    // 2. With "landscape" when Alice starts screen sharing (screen shares always use landscape)
    // 3. With "portrait" again when Alice stops screen sharing and returns to user tile
    expect(onPipMediaOrientationUpdate).toHaveBeenCalledTimes(3);
    expect(onPipMediaOrientationUpdate).toHaveBeenNthCalledWith(1, "portrait");
    expect(onPipMediaOrientationUpdate).toHaveBeenNthCalledWith(2, "landscape");
    expect(onPipMediaOrientationUpdate).toHaveBeenNthCalledWith(3, "portrait");
  });

  test("PiP tile in expanded spotlight layout switches speakers without layout shifts", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      // Switch to spotlight immediately
      const modeInputMarbles = "     s";
      // And expand the spotlight immediately
      const expandInputMarbles = "   a";
      // First Bob speaks, then Dave, then Bob again
      const bSpeakingInputMarbles = "n-yn--yn";
      const dSpeakingInputMarbles = "n---yn";
      // Should show Alice (presenter) in the PiP, then Bob, then Dave, then Bob
      // again
      const expectedLayoutMarbles = "a-b-c-b";

      withCallViewModel(
        {
          remoteParticipants$: constant([
            aliceParticipant,
            bobParticipant,
            daveParticipant,
          ]),
          rtcMembers$: constant([
            localRtcMember,
            aliceRtcMember,
            bobRtcMember,
            daveRtcMember,
          ]),
          speaking: new Map([
            [bobParticipant, behavior(bSpeakingInputMarbles, yesNo)],
            [daveParticipant, behavior(dSpeakingInputMarbles, yesNo)],
          ]),
          sharingScreen: new Map([[aliceParticipant, constant(true)]]),
        },
        (vm) => {
          schedule(modeInputMarbles, {
            s: () => vm.layoutSwitchVm$.value!.setLayout("spotlight"),
          });
          schedule(expandInputMarbles, {
            a: () => vm.toggleSpotlightExpanded$.value!(),
          });

          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                type: "spotlight-expanded",
                spotlight: [`${aliceId}:0:screen-share`],
                pip: `${aliceId}:0`,
              },
              b: {
                type: "spotlight-expanded",
                spotlight: [`${aliceId}:0:screen-share`],
                pip: `${bobId}:0`,
              },
              c: {
                type: "spotlight-expanded",
                spotlight: [`${aliceId}:0:screen-share`],
                pip: `${daveId}:0`,
              },
            },
          );

          // While we expect the media on the PiP tile to change, layout$ itself
          // should *never* meaningfully change. That is, we expect the same PiP
          // tile to exist throughout the test and just have its media swapped out
          // when the speaker changes, rather than for tiles to animate in/out.
          // This is meaningful for keeping the interface not too visually
          // distracting during back-and-forth conversations.
          expectObservable(
            vm.layout$.pipe(
              distinctUntilChanged(deepCompare),
              debounceTime(0),
              map(() => "x"),
            ),
          ).toBe("x"); // Expect just one emission
        },
      );
    });
  });

  test("PiP tile in expanded spotlight layout avoids redundantly showing local user", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      // Switch to spotlight immediately
      const modeInputMarbles = "       s";
      // And expand the spotlight immediately
      const expandInputMarbles = "     a";
      // First no one else is in the call, then Alice joins
      const participantInputMarbles = "ab";
      // First local user should be in the spotlight, then they appear in PiP
      // only once Alice has joined
      const expectedLayoutMarbles = "  ab";

      withCallViewModel(
        {
          rtcMembers$: behavior(participantInputMarbles, {
            a: [localRtcMember],
            b: [localRtcMember, aliceRtcMember],
          }),
          videoEnabled: new Map<Participant, Behavior<boolean>>([
            [localParticipant, constant(true)],
            [aliceParticipant, constant(true)],
          ]),
        },
        (vm) => {
          schedule(modeInputMarbles, {
            s: () => vm.layoutSwitchVm$.value!.setLayout("spotlight"),
          });
          schedule(expandInputMarbles, {
            a: () => vm.toggleSpotlightExpanded$.value!(),
          });

          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                type: "spotlight-expanded",
                spotlight: [`${localId}:0`],
                pip: undefined,
              },
              b: {
                type: "spotlight-expanded",
                spotlight: [`${aliceId}:0`],
                pip: `${localId}:0`,
              },
            },
          );
        },
      );
    });
  });

  test("expanded spotlight layout hides PiP tile in one-on-one voice call", () => {
    withTestScheduler(({ schedule, expectObservable }) => {
      withCallViewModel(
        {
          remoteParticipants$: constant([aliceParticipant]),
          roomMembers: [local, alice],
          rtcMembers$: constant([localRtcMember, aliceRtcMember]),
          videoEnabled: new Map<Participant, Behavior<boolean>>([
            [localParticipant, constant(false)],
            [aliceParticipant, constant(false)],
          ]),
        },
        (vm) => {
          schedule("s", {
            s: () => vm.layoutSwitchVm$.value!.setLayout("spotlight"),
          });
          schedule("a", {
            a: () => vm.toggleSpotlightExpanded$.value!(),
          });

          // Layout should show remote tile only
          expectObservable(summarizeLayout$(vm.layout$)).toBe("a", {
            a: {
              type: "spotlight-expanded",
              spotlight: [`${aliceId}:0`],
              pip: undefined,
            },
          });
        },
      );
    });
  });

  test("spotlight remembers whether it's expanded", () => {
    withTestScheduler(({ schedule, expectObservable }) => {
      // Start in spotlight mode, then switch to grid and back to spotlight a
      // couple times
      const modeInputMarbles = "     s-gs-gs";
      // Expand and collapse the spotlight
      const expandInputMarbles = "   -a--a";
      // Spotlight should stay expanded during the first mode switch, and stay
      // collapsed during the second mode switch
      const expectedLayoutMarbles = "abcbada";

      withCallViewModel(
        {
          remoteParticipants$: constant([aliceParticipant, bobParticipant]),
          rtcMembers$: constant([localRtcMember, aliceRtcMember, bobRtcMember]),
        },
        (vm) => {
          schedule(modeInputMarbles, {
            s: () => vm.layoutSwitchVm$.value!.setLayout("spotlight"),
            g: () => vm.layoutSwitchVm$.value!.setLayout("grid"),
          });
          schedule(expandInputMarbles, {
            a: () => vm.toggleSpotlightExpanded$.value!(),
          });

          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                type: "spotlight-landscape",
                spotlight: [`${aliceId}:0`],
                grid: [`${localId}:0`, `${bobId}:0`],
              },
              b: {
                type: "spotlight-expanded",
                spotlight: [`${aliceId}:0`],
                pip: undefined,
              },
              c: {
                type: "grid",
                spotlight: undefined,
                grid: [`${localId}:0`, `${aliceId}:0`, `${bobId}:0`],
              },
              d: {
                type: "grid",
                spotlight: undefined,
                grid: [`${localId}:0`, `${bobId}:0`, `${aliceId}:0`],
              },
            },
          );
        },
      );
    });
  });

  test("participants must have a MatrixRTCSession to be visible", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      // iterate through a number of combinations of participants and MatrixRTC memberships
      // Bob never has an MatrixRTC membership
      const participantInputMarbles = "abcd-c";
      // Bob even tries to share his screen at the end
      const bobSharingInputMarbles = " n---yn";
      // Bob should never be visible
      const expectedLayoutMarbles = "  a-bc-b";

      withCallViewModel(
        {
          remoteParticipants$: behavior(participantInputMarbles, {
            a: [],
            b: [bobParticipant],
            c: [aliceParticipant, bobParticipant],
            d: [aliceParticipant, daveParticipant, bobParticipant],
          }),
          rtcMembers$: behavior(participantInputMarbles, {
            a: [localRtcMember],
            b: [localRtcMember],
            c: [localRtcMember, aliceRtcMember],
            d: [localRtcMember, aliceRtcMember, daveRtcMember],
            e: [localRtcMember, aliceRtcMember, daveRtcMember],
          }),
          sharingScreen: new Map([
            [bobParticipant, behavior(bobSharingInputMarbles, yesNo)],
          ]),
        },
        (vm) => {
          vm.layoutSwitchVm$.value!.setLayout("grid");
          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                type: "grid",
                spotlight: undefined,
                grid: [`${localId}:0`],
              },
              b: {
                type: "one-on-one-desktop",
                pip: `${localId}:0`,
                spotlight: `${aliceId}:0`,
              },
              c: {
                type: "grid",
                spotlight: undefined,
                grid: [`${localId}:0`, `${aliceId}:0`, `${daveId}:0`],
              },
            },
          );
        },
      );
    });
  });

  it("should show at least one tile per MatrixRTCSession", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      // iterate through some combinations of MatrixRTC memberships
      const scenarioInputMarbles = " abcd";
      // There should always be one tile for each MatrixRTCSession
      const expectedLayoutMarbles = "abcd";

      withCallViewModel(
        {
          rtcMembers$: behavior(scenarioInputMarbles, {
            a: [localRtcMember],
            b: [localRtcMember, aliceRtcMember],
            c: [localRtcMember, aliceRtcMember, daveRtcMember],
            d: [localRtcMember, daveRtcMember],
          }),
        },
        (vm) => {
          vm.layoutSwitchVm$.value!.setLayout("grid");
          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                type: "grid",
                spotlight: undefined,
                grid: [`${localId}:0`],
              },
              b: {
                type: "one-on-one-desktop",
                pip: `${localId}:0`,
                spotlight: `${aliceId}:0`,
              },
              c: {
                type: "grid",
                spotlight: undefined,
                grid: [`${localId}:0`, `${aliceId}:0`, `${daveId}:0`],
              },
              d: {
                type: "one-on-one-desktop",
                pip: `${localId}:0`,
                spotlight: `${daveId}:0`,
              },
            },
          );
        },
      );
    });
  });

  it("should rank raised hands above video feeds and below speakers and presenters", () => {
    withTestScheduler(({ schedule, expectObservable }) => {
      // There should always be one tile for each MatrixRTCSession
      const expectedLayoutMarbles = "ab";

      withCallViewModel(
        {
          remoteParticipants$: constant([aliceParticipant, bobParticipant]),
          rtcMembers$: constant([localRtcMember, aliceRtcMember, bobRtcMember]),
        },
        (vm, _rtcSession, { raisedHands$ }) => {
          schedule("ab", {
            a: () => {
              // We imagine that only two tiles (the first two) will be visible on screen at a time
              vm.layout$.subscribe((layout) => {
                if (layout.type === "grid") {
                  layout.setVisibleTiles(2);
                }
              });
            },
            b: () => {
              raisedHands$.next({
                [`${bobRtcMember.userId}:${bobRtcMember.deviceId}`]: {
                  time: new Date(),
                  reactionEventId: "",
                  membershipEventId: "",
                },
              });
            },
          });
          expectObservable(summarizeLayout$(vm.layout$)).toBe(
            expectedLayoutMarbles,
            {
              a: {
                type: "grid",
                spotlight: undefined,
                grid: [
                  `${localId}:0`,
                  "@alice:example.org:AAAA:0",
                  "@bob:example.org:BBBB:0",
                ],
              },
              b: {
                type: "grid",
                spotlight: undefined,
                grid: [
                  `${localId}:0`,
                  // Bob shifts up!
                  "@bob:example.org:BBBB:0",
                  "@alice:example.org:AAAA:0",
                ],
              },
            },
          );
        },
      );
    });
  });

  function nooneEverThere$<T>(
    behavior: (marbles: string, values: Record<string, T[]>) => Behavior<T[]>,
  ): Behavior<T[]> {
    return behavior("a-b-c-d", {
      a: [], // Start empty
      b: [], // Alice joins
      c: [], // Alice still there
      d: [], // Alice leaves
    });
  }

  function participantJoinLeave$(
    behavior: (
      marbles: string,
      values: Record<string, Participant[]>,
    ) => Behavior<Participant[]>,
  ): Behavior<Participant[]> {
    return behavior("a-b-c-d", {
      a: [], // Start empty
      b: [aliceParticipant], // Alice joins
      c: [aliceParticipant], // Alice still there
      d: [], // Alice leaves
    });
  }

  function rtcMemberJoinLeave$(
    behavior: (
      marbles: string,
      values: Record<string, CallMembership[]>,
    ) => Behavior<CallMembership[]>,
  ): Behavior<CallMembership[]> {
    return behavior("a-b-c-d", {
      a: [localRtcMember], // Start empty
      b: [localRtcMember, aliceRtcMember], // Alice joins
      c: [localRtcMember, aliceRtcMember], // Alice still there
      d: [localRtcMember], // Alice leaves
    });
  }

  test("autoLeave$ emits only when autoLeaveWhenOthersLeft option is enabled", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      withCallViewModel(
        {
          remoteParticipants$: participantJoinLeave$(behavior),
          rtcMembers$: rtcMemberJoinLeave$(behavior),
        },
        (vm) => {
          expectObservable(vm.autoLeave$).toBe("------a", {
            a: "allOthersLeft",
          });
        },
        {
          autoLeaveWhenOthersLeft: true,
        },
      );
    });
  });

  test("autoLeave$ never emits autoLeaveWhenOthersLeft option is enabled but no-one is there", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      withCallViewModel(
        {
          remoteParticipants$: nooneEverThere$(behavior),
          rtcMembers$: nooneEverThere$(behavior),
        },
        (vm) => {
          expectObservable(vm.autoLeave$).toBe("-");
        },
        {
          autoLeaveWhenOthersLeft: true,
        },
      );
    });
  });

  test("autoLeave$ doesn't emit when autoLeaveWhenOthersLeft option is disabled and all others left", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      withCallViewModel(
        {
          remoteParticipants$: participantJoinLeave$(behavior),
          rtcMembers$: rtcMemberJoinLeave$(behavior),
        },
        (vm) => {
          expectObservable(vm.autoLeave$).toBe("-");
        },
        {
          autoLeaveWhenOthersLeft: false,
        },
      );
    });
  });

  test("autoLeave$ emits when autoLeaveWhenOthersLeft option is enabled and all others left", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      withCallViewModel(
        {
          remoteParticipants$: behavior("a-b-c-d", {
            a: [], // Alone
            b: [aliceParticipant], // Alice joins
            c: [aliceParticipant],
            d: [], // Local joins with a second device
          }),
          rtcMembers$: behavior("a-b-c-d", {
            a: [localRtcMember], // Start empty
            b: [localRtcMember, aliceRtcMember], // Alice joins
            c: [localRtcMember, aliceRtcMember, localRtcMemberDevice2], // Alice still there
            d: [localRtcMember, localRtcMemberDevice2], // The second Alice leaves
          }),
        },
        (vm) => {
          expectObservable(vm.autoLeave$).toBe("------a", {
            a: "allOthersLeft",
          });
        },
        {
          autoLeaveWhenOthersLeft: true,
        },
      );
    });
  });

  test("recipient has placeholder tile while ringing or timed out", () => {
    withTestScheduler(({ schedule, expectObservable }) => {
      withCallViewModel(
        {
          roomMembers: [alice, local], // Simulate a DM
        },
        (vm, rtcSession) => {
          // Fire a ringing notification
          schedule("n", {
            n: () => {
              rtcSession.emit(
                MatrixRTCSessionEvent.DidSendCallNotification,
                mockRingEvent("$notif1", 30),
              );
            },
          });

          expectObservable(vm.ringingVm$).toBe("(ab)", {
            a: undefined,
            b: expect.objectContaining({
              type: "ringing",
              userId: alice.userId,
              intent: RTC_CALL_INTENT_AUDIO,
            }),
          });
          // Layout should show placeholder media for the participant we're
          // ringing the entire time (even once timed out)
          expectObservable(summarizeLayout$(vm.layout$)).toBe("a", {
            a: {
              type: "one-on-one-desktop",
              spotlight: `${localId}:0`,
              pip: `ringing:${aliceUserId}`,
            },
          });
        },
        { waitForCallPickup: true },
      );
    });
  });

  test("recipient's placeholder tile is replaced by their real tile once they answer", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      withCallViewModel(
        {
          // Alice answers after 20ms
          rtcMembers$: behavior("a 20ms b", {
            a: [localRtcMember],
            b: [localRtcMember, aliceRtcMember],
          }),
          roomMembers: [alice, local], // Simulate a DM
        },
        (vm, rtcSession) => {
          // Fire a ringing notification
          schedule("n", {
            n: () => {
              rtcSession.emit(
                MatrixRTCSessionEvent.DidSendCallNotification,
                mockRingEvent("$notif1", 30),
              );
            },
          });

          // Should ring until Alice joins
          expectObservable(vm.ringingVm$).toBe("(ab) 17ms a", {
            a: undefined,
            b: expect.objectContaining({
              type: "ringing",
              userId: alice.userId,
              intent: RTC_CALL_INTENT_AUDIO,
            }),
          });
          // Layout should show placeholder media for the participant we're
          // ringing the entire time
          expectObservable(summarizeLayout$(vm.layout$)).toBe("a 20ms b", {
            a: {
              type: "one-on-one-desktop",
              spotlight: `${localId}:0`,
              pip: `ringing:${aliceUserId}`,
            },
            b: {
              type: "one-on-one-desktop",
              spotlight: `${aliceId}:0`,
              pip: `${localId}:0`,
            },
          });
        },
        { waitForCallPickup: true },
      );
    });
  });

  test("ringing picks the human recipient over a functional member listed first", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      withCallViewModel(
        {
          // Alice answers after 20ms
          rtcMembers$: behavior("a 20ms b", {
            a: [localRtcMember],
            b: [localRtcMember, aliceRtcMember],
          }),
          // A DM with a bot, where the bot happens to come first
          roomMembers: [bob, alice, local],
          functionalMembers: [bob.userId],
        },
        (vm, rtcSession) => {
          // Fire a ringing notification with a 30ms lifetime
          schedule("n", {
            n: () => {
              rtcSession.emit(
                MatrixRTCSessionEvent.DidSendCallNotification,
                mockRingEvent("$notif1", 30),
              );
            },
          });

          // Alice, not the bot, is the recipient, and her pickup stops the ring
          expectObservable(vm.ringingVm$).toBe("(ab) 17ms a", {
            a: undefined,
            b: expect.objectContaining({
              type: "ringing",
              userId: alice.userId,
              intent: RTC_CALL_INTENT_AUDIO,
            }),
          });
          // The ring was answered, so the lifetime running out must not leave
          expectObservable(vm.autoLeave$).toBe("-");
        },
        { waitForCallPickup: true },
      );
    });
  });

  it.skip("audio output changes when toggling earpiece mode", () => {
    withTestScheduler(({ schedule, expectObservable }) => {
      const devices = new MediaDevices(testScope(), {
        controlledAudioDevices: true,
      });

      window.controls.setAvailableAudioDevices([
        { id: "speaker", name: "Speaker", isSpeaker: true },
        { id: "earpiece", name: "Handset", isEarpiece: true },
        { id: "headphones", name: "Headphones" },
      ]);
      window.controls.setAudioDevice("headphones");

      const toggleInputMarbles = "         -aaa";
      const expectedEarpieceModeMarbles = "n-yn";
      const expectedTargetStateMarbles = " sese";

      withCallViewModel({ mediaDevices: devices }, (vm) => {
        schedule(toggleInputMarbles, {
          a: () => getValue(vm.audioOutputSwitcher$)?.switch(),
        });
        expectObservable(vm.earpieceMode$).toBe(
          expectedEarpieceModeMarbles,
          yesNo,
        );
        expectObservable(
          vm.audioOutputSwitcher$.pipe(
            map((switcher) => switcher?.targetOutput),
          ),
        ).toBe(expectedTargetStateMarbles, { s: "speaker", e: "earpiece" });
      });
    });
  });
});

describe("callViewModelOptionsFromParams", () => {
  // The defaults on CallViewModelOptions describe a standalone Element Call, so
  // a widget caller that drops one of these gets standalone behaviour rather
  // than an error. These check the whole chain from URL to options, which is
  // where that went wrong for the SDK.
  const widgetUrl = (extra: string): string =>
    `#?widgetId=id&parentUrl=${encodeURIComponent("http://parent")}&${extra}`;

  it("carries hideScreensharing", () => {
    const params = computeUrlParams("", widgetUrl("hideScreensharing=true"));
    expect(callViewModelOptionsFromParams(params).hideScreensharing).toBe(true);
  });
});

describe("initialPublishRequests", () => {
  it.each([
    { denied: "camera", published: "microphone" },
    { denied: "microphone", published: "camera" },
  ] as const)(
    "leaves a denied $denied out of the join, so the $published is still published",
    ({ denied, published }) => {
      const muteStates = mockMuteStates();
      vi.spyOn(muteStates.audio.enabled$, "value", "get").mockReturnValue(true);
      vi.spyOn(muteStates.video.enabled$, "value", "get").mockReturnValue(true);
      const mediaDevices = mockMediaDevices({});
      vi.spyOn(
        mediaDevices.permissions[denied].denied$,
        "value",
        "get",
      ).mockReturnValue(true);

      expect(
        initialPublishRequests(muteStates, mediaDevices, {}).map(
          ({ source }) => source,
        ),
      ).toEqual([published]);
    },
  );
});

describe("a camera with a video processor", () => {
  const withCallViewModel = withCallViewModelInMode(MatrixRTCMode.Matrix_2_0);
  const processor = { name: "effect" } as VideoProcessor;

  /** The handler the view model gives the camera's mute switch. */
  const cameraHandler = (setHandler: {
    mock: { calls: [Handler][] };
  }): Handler => setHandler.mock.calls[1][0];

  it("starts each camera track with the processor", () => {
    const muteStates = mockMuteStates();
    vi.spyOn(muteStates.video.enabled$, "value", "get").mockReturnValue(true);
    expect(
      initialPublishRequests(
        muteStates,
        mockMediaDevices({}),
        {},
        { supported: true, processor },
      ).find((request) => request.source === "camera"),
    ).toMatchObject({ processor });
  });

  it("leaves the camera out of the join while the processor is prepared", () => {
    const muteStates = mockMuteStates();
    vi.spyOn(muteStates.video.enabled$, "value", "get").mockReturnValue(true);
    const sources = (wait?: "preparing"): string[] =>
      initialPublishRequests(
        muteStates,
        mockMediaDevices({}),
        {},
        {
          supported: true,
          processor: undefined,
          wait,
        },
      ).map((request) => request.source);
    expect(sources("preparing")).not.toContain("camera");
    expect(sources()).toContain("camera");
  });

  it("waits to make a camera track until it is known the processor builds", async () => {
    const setHandler = vi.spyOn(MuteState.prototype, "setHandler");
    onTestFinished(() => setHandler.mockRestore());
    const effects$ = new BehaviorSubject<BackgroundEffectsState>({
      supported: true,
      processor: undefined,
      wait: "preparing",
    });
    let participation: RTCParticipation | undefined;
    withCallViewModel(
      {},
      (_vm, _session, { rtcParticipation }) => {
        participation = rtcParticipation;
      },
      { backgroundEffectsState$: effects$ },
    );
    const camera = participation!.localMember$.value?.tracks$.value?.find(
      (track) => track.source === "camera",
    ) as LocalVideoMediaTrack;
    const turnedOn = cameraHandler(setHandler)(true);
    await flushPromises();
    expect(camera.setEnabled).not.toHaveBeenCalledWith(true);

    effects$.next({ supported: true, processor });
    await turnedOn;
    expect(camera.setEnabled).toHaveBeenCalledWith(true);
    expect(participation!.publish).not.toHaveBeenCalled();
  });

  it("turns the camera on only once its processor is on the track", async () => {
    const setHandler = vi.spyOn(MuteState.prototype, "setHandler");
    onTestFinished(() => setHandler.mockRestore());
    const effects$ = new BehaviorSubject<BackgroundEffectsState>({
      supported: true,
      processor: undefined,
      wait: "preparing",
    });
    let participation: RTCParticipation | undefined;
    withCallViewModel(
      {},
      (_vm, _session, { rtcParticipation }) => {
        participation = rtcParticipation;
      },
      { backgroundEffectsState$: effects$ },
    );
    const camera = participation!.localMember$.value?.tracks$.value?.find(
      (track) => track.source === "camera",
    ) as LocalVideoMediaTrack;
    // Attaching takes its time, as the pipeline is built on the track
    let attached!: () => void;
    vi.mocked(camera.setProcessor).mockReturnValueOnce(
      new Promise<void>((resolve) => {
        attached = resolve;
      }),
    );
    const turnedOn = cameraHandler(setHandler)(true);
    effects$.next({ supported: true, processor });
    await flushPromises();
    expect(camera.setProcessor).toHaveBeenCalledWith(processor);
    expect(camera.setEnabled).not.toHaveBeenCalledWith(true);

    attached();
    await turnedOn;
    expect(camera.setEnabled).toHaveBeenCalledWith(true);
  });

  // The SDK builds the processor on the camera's restart, before the room
  // sees a frame, so the track is unmuted rather than published anew
  it("turns on a camera turned off before the processor was chosen", async () => {
    const setHandler = vi.spyOn(MuteState.prototype, "setHandler");
    onTestFinished(() => setHandler.mockRestore());
    const effects$ = new BehaviorSubject<BackgroundEffectsState>({
      supported: true,
      processor: undefined,
    });
    let participation: RTCParticipation | undefined;
    withCallViewModel(
      {},
      (_vm, _session, { rtcParticipation }) => {
        participation = rtcParticipation;
      },
      { backgroundEffectsState$: effects$ },
    );
    effects$.next({ supported: true, processor });
    await cameraHandler(setHandler)(true);
    await flushPromises();

    expect(participation!.unpublish).not.toHaveBeenCalled();
    expect(participation!.publish).not.toHaveBeenCalled();
  });
});

describe("low bandwidth mode", () => {
  const withCallViewModel = withCallViewModelInMode(MatrixRTCMode.Matrix_2_0);
  const onOff = { y: true, n: false };

  test("starts off, and stops and resumes receiving video as it is turned on and off", () => {
    withCallViewModel({}, (vm, _session, { rtcParticipation }) => {
      expect(vm.lowBandwidth$.value).toBe(false);
      expect(rtcParticipation.setReceiveVideo).toHaveBeenLastCalledWith(true);

      vm.setLowBandwidth(true);
      expect(vm.lowBandwidth$.value).toBe(true);
      expect(rtcParticipation.setReceiveVideo).toHaveBeenLastCalledWith(false);

      vm.setLowBandwidth(false);
      expect(vm.lowBandwidth$.value).toBe(false);
      expect(rtcParticipation.setReceiveVideo).toHaveBeenLastCalledWith(true);
    });
  });

  test("has the camera's mute state follow it for as long as the call lasts", () => {
    const follow = vi.spyOn(MuteState.prototype, "followForceMuteTemp");
    onTestFinished(() => follow.mockRestore());
    withCallViewModel({}, (vm) => {
      expect(follow).toHaveBeenCalledExactlyOnceWith(
        expect.any(ObservableScope),
        vm.lowBandwidth$,
      );
    });
  });

  test("shows a camera that is still sending as off while on", () => {
    withTestScheduler(({ schedule, expectObservable }) => {
      withCallViewModel(
        {
          // Three, for the grid
          remoteParticipants$: constant([aliceParticipant, bobParticipant]),
          rtcMembers$: constant([localRtcMember, aliceRtcMember, bobRtcMember]),
          videoEnabled: new Map([[aliceParticipant, constant(true)]]),
        },
        (vm) => {
          schedule("-yn", {
            y: () => vm.setLowBandwidth(true),
            n: () => vm.setLowBandwidth(false),
          });
          expectObservable(
            gridMedia$(vm.layout$, `${aliceId}:0`).pipe(
              switchMap((media) => media?.videoEnabled$ ?? NEVER),
              distinctUntilChanged(),
            ),
          ).toBe("yny", onOff);
        },
      );
    });
  });

  test("shows a remote screen share as usual while on", () => {
    withTestScheduler(({ schedule, expectObservable }) => {
      withCallViewModel(
        {
          remoteParticipants$: constant([aliceParticipant]),
          rtcMembers$: constant([localRtcMember, aliceRtcMember]),
          sharingScreen: new Map([[aliceParticipant, constant(true)]]),
        },
        (vm) => {
          schedule("-yn", {
            y: () => vm.setLowBandwidth(true),
            n: () => vm.setLowBandwidth(false),
          });
          expectObservable(
            spotlightMedia$(vm.layout$, `${aliceId}:0:screen-share`).pipe(
              map((share) => share !== undefined),
              distinctUntilChanged(),
            ),
          ).toBe("y", onOff);
        },
      );
    });
  });

  test("stops our screen share when turned on, and starts none while on", () => {
    const getDisplayMedia = stubGetDisplayMedia();
    const sharing$ = new BehaviorSubject(true);
    withCallViewModel(
      {
        sharingScreen: new Map([[localParticipant, sharing$]]),
      },
      (vm, _session, { rtcParticipation }) => {
        expect(vm.sharingScreen$.value).toBe(true);
        vm.setLowBandwidth(true);
        expect(rtcParticipation.unpublish).toHaveBeenCalledExactlyOnceWith(
          "screenShare",
        );
        sharing$.next(false);

        vm.toggleScreenSharing!();
        expect(rtcParticipation.publish).not.toHaveBeenCalledWith(
          expect.objectContaining({ source: "screenShare" }),
        );

        // Not restarted when the mode is turned off
        vm.setLowBandwidth(false);
        expect(rtcParticipation.publish).not.toHaveBeenCalledWith(
          expect.objectContaining({ source: "screenShare" }),
        );
        expect(getDisplayMedia).not.toHaveBeenCalled();
      },
    );
  });

  /** Lets the view model offer screen sharing, as a desktop browser does. */
  function stubGetDisplayMedia(): ReturnType<typeof vi.fn> {
    const getDisplayMedia = vi.fn();
    const original = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { ...navigator.mediaDevices, getDisplayMedia },
    });
    onTestFinished(() => {
      if (original) Object.defineProperty(navigator, "mediaDevices", original);
      else Reflect.deleteProperty(navigator, "mediaDevices");
    });
    return getDisplayMedia;
  }

  function spotlightMedia$(
    layout$: Observable<Layout>,
    id: string,
  ): Observable<MediaViewModel | undefined> {
    return layout$.pipe(
      switchMap((layout) =>
        layout.type === "spotlight-landscape"
          ? layout.spotlight.vm.media$
          : NEVER,
      ),
      map((media) => media.find((m) => m.id === id)),
    );
  }
});

describe("in picture-in-picture", () => {
  const withCallViewModel = withCallViewModelInMode(MatrixRTCMode.Matrix_2_0);

  test("the toasts' announcements carry on, on a phone too", () => {
    getPlatform.mockReturnValue("ios");
    try {
      withTestScheduler(({ behavior, schedule, expectObservable }) => {
        withCallViewModel(
          {
            // Three, for the poor connection hint
            remoteParticipants$: constant([aliceParticipant, bobParticipant]),
            rtcMembers$: constant([
              localRtcMember,
              aliceRtcMember,
              bobRtcMember,
            ]),
            // Poor from frame 2, in picture-in-picture from frame 1
            allConnectionsQuality$: behavior("g-p", { g: "good", p: "poor" }),
          },
          (vm) => {
            schedule("-e--l", {
              e: () => window.controls.enablePip(),
              l: () => vm.setLowBandwidth(true),
            });
            expectObservable(vm.announcements$).toBe("--p-l", {
              p: "poor_connection",
              l: "low_bandwidth_mode",
            });
          },
        );
      });
    } finally {
      getPlatform.mockReturnValue("desktop");
    }
  });
});

describe("while a service is interrupted", () => {
  const withCallViewModel = withCallViewModelInMode(MatrixRTCMode.Matrix_2_0);
  const unavailability = {
    n: "none",
    l: "low_bandwidth_mode",
    s: "service_interruption",
  };
  const participationStates: Record<string, ParticipationState> = {
    j: { kind: "connecting" },
    c: { kind: "connected" },
    r: { kind: "reconnecting", reason: "sync" },
  };

  test("screen sharing is unavailable for Low bandwidth mode first, then for a media drop", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      withCallViewModel(
        // Our media drops on frame 3 and comes back on frame 6
        { connected$: behavior("c--s--c", { c: true, s: false }) },
        (vm) => {
          schedule("-y---n", {
            y: () => vm.setLowBandwidth(true),
            n: () => vm.setLowBandwidth(false),
          });
          expectObservable(
            vm.screenSharingUnavailable$.pipe(
              map((unavailable) => unavailable?.reason ?? "none"),
              distinctUntilChanged(),
            ),
          ).toBe("nl---sn", unavailability);
        },
      );
    });
  });

  test("a running screen share can still be stopped while our media is down", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      withCallViewModel(
        {
          // Our media drops on frame 2, while we share, and is back on 6
          connected$: behavior("c-s---c", { c: true, s: false }),
          // We stop sharing on frame 4
          sharingScreen: new Map([
            [localParticipant, behavior("y---n", yesNo)],
          ]),
        },
        (vm) => {
          expectObservable(
            vm.screenSharingUnavailable$.pipe(
              map((unavailable) => unavailable?.reason ?? "none"),
              distinctUntilChanged(),
            ),
          ).toBe("n---s-n", unavailability);
        },
      );
    });
  });

  test("reactions are unavailable until joined and while the homeserver is out of reach", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      withCallViewModel(
        { participationState$: behavior("jc-r-c", participationStates) },
        (vm) => {
          expectObservable(vm.reactionsUnavailable$).toBe("yn-y-n", {
            y: true,
            n: false,
          });
        },
      );
    });
  });

  test("remote media keeps playing while only the homeserver is out of reach", () => {
    const setVolume = vi.fn();
    withTestScheduler(({ behavior, expectObservable }) => {
      withCallViewModel(
        {
          // Three, for the grid
          remoteParticipants$: constant([aliceParticipant, bobParticipant]),
          rtcMembers$: constant([localRtcMember, aliceRtcMember, bobRtcMember]),
          // The homeserver is out of reach from frame 1 to frame 4
          participationState$: behavior("cr---c", participationStates),
          videoEnabled: new Map([[aliceParticipant, constant(true)]]),
          speaking: new Map([[aliceParticipant, behavior("n-y-n", yesNo)]]),
          setVolume: new Map([[aliceParticipant, setVolume]]),
        },
        (vm) => {
          const alice$ = gridMedia$(vm.layout$, `${aliceId}:0`);
          expectObservable(
            alice$.pipe(
              switchMap((media) => media?.videoEnabled$ ?? NEVER),
              distinctUntilChanged(),
            ),
          ).toBe("y", yesNo);
          expectObservable(
            alice$.pipe(
              switchMap((media) => media?.speaking$ ?? NEVER),
              distinctUntilChanged(),
            ),
          ).toBe("n-y-n", yesNo);
        },
      );
    });
    // Played at the volume chosen for it, which the outage leaves alone
    expect(setVolume.mock.calls).toEqual([[1]]);
  });

  test("reactions still show while only the homeserver is out of reach", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      withCallViewModel(
        {
          remoteParticipants$: constant([aliceParticipant]),
          rtcMembers$: constant([localRtcMember, aliceRtcMember]),
          // Alice reacts on frame 2, with the homeserver out of reach since 1
          participationState$: behavior("cr", participationStates),
        },
        (vm, _session, { reactions$ }) => {
          schedule("--r", {
            r: () =>
              reactions$.next({
                [`${aliceRtcMember.userId}:${aliceRtcMember.deviceId}`]: {
                  expireAfter: new Date(Date.now() + 60_000),
                  reactionOption: GenericReaction,
                },
              }),
          });
          expectObservable(
            vm.reactions$.pipe(
              map((reactions) => Object.keys(reactions).length),
            ),
          ).toBe("a-b", { a: 0, b: 1 });
        },
      );
    });
  });

  test("raised hands still show while only the homeserver is out of reach", () => {
    withTestScheduler(({ behavior, schedule, expectObservable }) => {
      withCallViewModel(
        {
          remoteParticipants$: constant([aliceParticipant]),
          rtcMembers$: constant([localRtcMember, aliceRtcMember]),
          // Alice raises her hand on frame 2, with the homeserver out of
          // reach since 1
          participationState$: behavior("cr", participationStates),
        },
        (vm, _session, { raisedHands$ }) => {
          schedule("--h", {
            h: () =>
              raisedHands$.next({
                [`${aliceRtcMember.userId}:${aliceRtcMember.deviceId}`]: {
                  time: new Date(),
                  reactionEventId: "",
                  membershipEventId: "",
                },
              }),
          });
          expectObservable(
            vm.handsRaised$.pipe(map((hands) => Object.keys(hands).length)),
          ).toBe("a-b", { a: 0, b: 1 });
        },
      );
    });
  });

  test("reactions stay available while only our media is down", () => {
    withTestScheduler(({ behavior, expectObservable }) => {
      withCallViewModel(
        { connected$: behavior("c-s-c", { c: true, s: false }) },
        (vm) => {
          expectObservable(
            vm.reactionsUnavailable$.pipe(distinctUntilChanged()),
          ).toBe("n", { n: false });
        },
      );
    });
  });
});
