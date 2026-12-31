/*
Copyright 2025 Element Corp.
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type BackendConnection,
  type Behavior,
  constant,
  E2eeType,
  type LocalRTCMember,
  type RTCParticipation,
  type MatrixRTCMode,
  MediaConnectionState,
  type ObservableScope,
  type ParticipationState,
  type RemoteRTCMember,
  type CombinedConnectionQuality,
} from "@element-hq/matrixrtc-sdk";
import EventEmitter from "events";
import {
  ClientEvent,
  KnownMembership,
  type MatrixEvent,
  type RoomMember,
  type MatrixClient,
  UNSTABLE_ELEMENT_FUNCTIONAL_USERS,
} from "matrix-js-sdk";
import type { CallMembership } from "matrix-js-sdk/lib/matrixrtc";
import { SyncState } from "matrix-js-sdk/lib/sync";
import { BehaviorSubject, map, of, switchMap } from "rxjs";

import { type RaisedHandInfo, type ReactionInfo } from "../../reactions";
import {
  mockConfig,
  mockLiveTimeline,
  mockMatrixRoom,
  mockMatrixRoomMember,
  mockRTCParticipation,
  mockAudioTrack,
  mockMediaDevices,
  mockVideoTrack,
  type MockTracks,
  mockMuteStates,
  MockRTCSession,
  mockRTCMember,
  testScope,
} from "../../utils/test";
import {
  alice,
  aliceDoppelganger,
  bob,
  bobZeroWidthSpace,
  daveRTL,
  daveRTLRtcMember,
  local,
  localRtcMember,
} from "../../utils/test-fixtures";
import { type MediaDevices } from "../MediaDevices";
import {
  createSentCallNotification$,
  observeSentCallNotification$,
} from "./CallNotificationLifecycle";
import {
  type CallViewModel,
  createCallViewModel$,
  type CallViewModelOptions,
} from "./CallViewModel";

mockConfig({
  livekit: { livekit_service_url: "http://my-default-service-url.com" },
});

const carol = local;

const dave = mockMatrixRoomMember(daveRTLRtcMember, { rawDisplayName: "Dave" });

/** Whoever publishes media: a stand-in for a LiveKit participant, by identity. */
export interface Participant {
  identity: string;
}

export interface CallViewModelInputs {
  /** The members whose media has arrived. The local member's always has. */
  remoteParticipants$: Behavior<Participant[]>;
  rtcMembers$: Behavior<Partial<CallMembership>[]>;
  roomMembers: RoomMember[];
  /** The user IDs the room marks as functional members (bots). */
  functionalMembers: string[];
  /** Whether the local transport is connected. */
  connected$: Behavior<boolean>;
  /** The participation's MatrixRTC state: its link to the homeserver. */
  participationState$: Behavior<ParticipationState>;
  /** The quality of the participation's media connections, combined. */
  allConnectionsQuality$: Behavior<CombinedConnectionQuality>;
  speaking: Map<Participant, Behavior<boolean>>;
  /** Spies on the volume each participant's microphone is played at. */
  setVolume: Map<Participant, (volume: number) => void>;
  videoEnabled: Map<Participant, Behavior<boolean>>;
  sharingScreen: Map<Participant, Behavior<boolean>>;
  mediaDevices: MediaDevices;
  initialSyncState: SyncState;
  viewSize$: Behavior<{ width: number; height: number }>;
}

export const localParticipant: Participant = { identity: "" };

export function withCallViewModel(mode: MatrixRTCMode) {
  return (
    {
      remoteParticipants$ = constant([]),
      rtcMembers$ = constant([localRtcMember]),
      roomMembers = [
        alice,
        aliceDoppelganger,
        bob,
        bobZeroWidthSpace,
        carol,
        dave,
        daveRTL,
      ],
      functionalMembers = [],
      connected$ = constant(true),
      participationState$ = constant<ParticipationState>({ kind: "connected" }),
      allConnectionsQuality$ = constant<CombinedConnectionQuality>("pending"),
      speaking = new Map(),
      setVolume = new Map(),
      videoEnabled = new Map(),
      sharingScreen = new Map(),
      mediaDevices = mockMediaDevices({}),
      initialSyncState = SyncState.Syncing,
      viewSize$ = constant({ width: 1000, height: 800 }),
    }: Partial<CallViewModelInputs> = {},
    continuation: (
      vm: CallViewModel,
      rtcSession: MockRTCSession,
      subjects: {
        raisedHands$: BehaviorSubject<Record<string, RaisedHandInfo>>;
        reactions$: BehaviorSubject<Record<string, ReactionInfo>>;
        /** The participation the view model was built on, with spies for its calls. */
        rtcParticipation: RTCParticipation;
      },
      setSyncState: (value: SyncState) => void,
    ) => void,
    options: Partial<CallViewModelOptions> = {},
  ): void => {
    let syncState = initialSyncState;
    const setSyncState = (value: SyncState): void => {
      const prev = syncState;
      syncState = value;
      room.client.emit(ClientEvent.Sync, value, prev);
    };
    const room = mockMatrixRoom({
      client: new (class extends EventEmitter {
        public getUserId(): string | undefined {
          return localRtcMember.userId;
        }

        public getDeviceId(): string {
          return localRtcMember.deviceId;
        }

        public getDomain(): string {
          return "example.com";
        }

        public getSyncState(): SyncState {
          return syncState;
        }
      })() as Partial<MatrixClient> as MatrixClient,
      getMembers: () => roomMembers,
      getMembersWithMembership: (membership: string) =>
        membership === KnownMembership.Join ? roomMembers : [],
      getLiveTimeline: mockLiveTimeline((type, stateKey) =>
        UNSTABLE_ELEMENT_FUNCTIONAL_USERS.matches(type) && stateKey === ""
          ? ({
              getContent: () => ({ service_members: functionalMembers }),
            } as Partial<MatrixEvent> as MatrixEvent)
          : null,
      ),
      _unstable_getStickyEvents: () => [],
    });
    const rtcSession = new MockRTCSession(room, []).withMemberships(
      rtcMembers$,
    );
    const scope = testScope();

    const tracksOf = (
      scope: ObservableScope,
      participant: Participant,
    ): Behavior<MockTracks> => {
      // A microphone and a camera are always published; the screen share
      // comes and goes
      const microphone = mockAudioTrack({
        isActive$: speaking.get(participant) ?? constant(false),
        ...(setVolume.has(participant) && {
          setVolume: setVolume.get(participant),
        }),
      });
      const camera = mockVideoTrack({
        source: "camera",
        muted$: scope.behavior(
          (videoEnabled.get(participant) ?? constant(false)).pipe(
            map((enabled) => !enabled),
          ),
        ),
      });
      const screenShare = mockVideoTrack({ source: "screenShare" });
      return scope.behavior(
        (sharingScreen.get(participant) ?? constant(false)).pipe(
          map((sharing) =>
            sharing ? [microphone, camera, screenShare] : [microphone, camera],
          ),
        ),
      );
    };
    const participantOf = (
      scope: ObservableScope,
      membership: CallMembership,
    ): Behavior<Participant | undefined> =>
      scope.behavior(
        remoteParticipants$.pipe(
          map((participants) =>
            participants.find(
              (p) => p.identity === membership.rtcBackendIdentity,
            ),
          ),
        ),
      );
    const memberOf = (
      scope: ObservableScope,
      membership: CallMembership,
    ): RemoteRTCMember =>
      mockRTCMember(false, {
        membership,
        roomMember: roomMembers.find((m) => m.userId === membership.userId),
        transportUrl: "http://my-default-service-url.com",
        tracks$: scope.behavior(
          participantOf(scope, membership).pipe(
            switchMap((participant) =>
              participant === undefined
                ? of(null)
                : tracksOf(scope, participant),
            ),
          ),
        ),
      });
    const remoteMembers$ = scope.behavior<RemoteRTCMember[]>(
      rtcMembers$.pipe(
        map((memberships) =>
          (memberships as CallMembership[])
            .filter(
              (m) =>
                m.userId !== localRtcMember.userId ||
                m.deviceId !== localRtcMember.deviceId,
            )
            .map((membership) => memberOf(scope, membership)),
        ),
      ),
    );
    // The participation's state says nothing about the media: a drop shows on
    // the local member's connection alone
    const localConnection$ = scope.behavior(
      connected$.pipe(
        map((connected): BackendConnection => ({
          transport: {
            type: "livekit",
            livekit_service_url: "http://my-default-service-url.com",
          },
          serverName: "example.org",
          state: connected
            ? MediaConnectionState.Connected
            : MediaConnectionState.Reconnecting,
          resolved: undefined,
          quality: null,
        })),
      ),
    );
    const localMember$ = scope.behavior<LocalRTCMember | null>(
      rtcMembers$.pipe(
        map((memberships) =>
          (memberships as CallMembership[]).some(
            (m) =>
              m.userId === localRtcMember.userId &&
              m.deviceId === localRtcMember.deviceId,
          )
            ? mockRTCMember(true, {
                membership: localRtcMember,
                roomMember: carol,
                mediaConnection$: localConnection$,
                tracks$: tracksOf(scope, localParticipant),
              })
            : null,
        ),
      ),
    );
    const rtcParticipation = mockRTCParticipation(scope, {
      localMember$,
      remoteMembers$,
      state$: participationState$,
      allConnectionsQuality$,
    });
    const muteStates = mockMuteStates();
    const raisedHands$ = new BehaviorSubject<Record<string, RaisedHandInfo>>(
      {},
    );
    const reactions$ = new BehaviorSubject<Record<string, ReactionInfo>>({});

    const vm = createCallViewModel$(
      scope,
      {
        rtcParticipation,
        matrixRoom: room,
        client: room.client,
        mediaDevices,
        muteStates,
        encryptionSystem: { kind: E2eeType.PER_PARTICIPANT },
        viewSize$,
        handsRaisedSubject$: raisedHands$,
        reactionsSubject$: reactions$,
      },
      {
        autoLeaveWhenOthersLeft: false,
        sentCallNotification$: createSentCallNotification$(
          scope,
          observeSentCallNotification$(rtcSession.asMockedSession()),
        ),
        ...options,
      },
    );
    void mode;

    continuation(
      vm,
      rtcSession,
      { raisedHands$, reactions$, rtcParticipation },
      setSyncState,
    );
  };
}
