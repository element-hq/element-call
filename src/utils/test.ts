/*
Copyright 2023, 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type AudioMediaTrack,
  type BackendConnection,
  type Behavior,
  constant,
  type EncryptionError,
  type LocalAudioMediaTrack,
  type LocalRTCMember,
  type LocalVideoMediaTrack,
  MediaConnectionState,
  type RTCMember,
  type RTCParticipation,
  type RTCSlot,
  type CombinedConnectionQuality,
  type ParticipationState,
  type PublishRequest,
  type RemoteRTCMember,
  type VideoMediaTrack,
} from "@element-hq/matrixrtc-sdk";
import { randomUUID } from "crypto";
import EventEmitter from "events";
import { type RemoteParticipant } from "livekit-client";
import {
  type EventTimeline,
  EventType,
  MatrixEvent,
  type Room as MatrixRoom,
  type Room,
  type RoomMember,
  type RoomState,
  TypedEventEmitter,
} from "matrix-js-sdk";
import {
  CallMembership,
  type LivekitFocusSelection,
  type UnstableLivekitTransport,
  type MatrixRTCSession,
  MatrixRTCSessionEvent,
  type MatrixRTCSessionEventHandlerMap,
  MembershipManagerEvent,
  type SessionMembershipData,
  Status,
  type Transport,
} from "matrix-js-sdk/lib/matrixrtc";
import {
  type KeyTransportEvents,
  type KeyTransportEventsHandlerMap,
} from "matrix-js-sdk/lib/matrixrtc/IKeyTransport";
import { type MembershipManagerEventHandlerMap } from "matrix-js-sdk/lib/matrixrtc/IMembershipManager";
import {
  BehaviorSubject,
  combineLatest,
  map,
  NEVER,
  type Observable,
  type SchedulerLike,
} from "rxjs";
import { type RunHelpers, TestScheduler } from "rxjs/testing";
import {
  expect,
  type Mock,
  type MockedObject,
  type MockInstance,
  onTestFinished,
  vi,
  vitest,
} from "vitest";

import { Config } from "../config/Config";
import {
  DEFAULT_CONFIG,
  type ResolvedConfigOptions,
} from "../config/ConfigOptions";
import { E2eeType } from "../e2ee/e2eeType";
import { nullHostBridge } from "../HostBridge";
import { type CallReconnectingReason } from "../state/CallViewModel/reconnectingReason";
import { type DevicePermission } from "../state/DevicePermissions";
import {
  createLocalUserMedia,
  type LocalUserMediaViewModel,
} from "../state/media/LocalUserMediaViewModel";
import {
  createRemoteScreenShare,
  type RemoteScreenShareViewModel,
} from "../state/media/RemoteScreenShareViewModel";
import {
  createRemoteUserMedia,
  type RemoteUserMediaViewModel,
} from "../state/media/RemoteUserMediaViewModel";
import { type MediaDevices } from "../state/MediaDevices";
import { MuteStates } from "../state/MuteStates";
import { ObservableScope } from "../state/ObservableScope";

export function withFakeTimers(continuation: () => void): void {
  vi.useFakeTimers();
  try {
    continuation();
  } finally {
    vi.useRealTimers();
  }
}

export async function flushPromises(): Promise<void> {
  await new Promise<void>((resolve) => window.setTimeout(resolve));
}

export interface OurRunHelpers extends RunHelpers {
  /**
   * Schedules a sequence of actions to happen, as described by a marble
   * diagram.
   */
  schedule: (marbles: string, actions: Record<string, () => void>) => void;
  behavior: <T>(
    marbles: string,
    values?: { [marble: string]: T },
    error?: unknown,
  ) => Behavior<T>;
  scope: ObservableScope;
}

interface TestRunnerGlobal {
  rxjsTestScheduler?: SchedulerLike;
}

/**
 * Create a new ObservableScope which ends when the current test ends.
 */
export function testScope(): ObservableScope {
  const scope = new ObservableScope();
  onTestFinished(() => scope.end());
  return scope;
}

/**
 * Runs a test against virtual time, with marble diagrams describing when
 * things happen. One frame is one millisecond. Timers and Date are faked for
 * the duration of the run and advance with the marbles, so the code under test
 * may time things with rxjs or with plain timers alike.
 */
export function withTestScheduler(
  continuation: (helpers: OurRunHelpers) => void,
): void {
  const ownsClock = !vi.isFakeTimers();
  // A date set without fake timers is a mock of its own, to give back after
  const mockedDate = ownsClock ? vi.getMockedSystemTime() : null;
  if (ownsClock) vi.useFakeTimers();
  else if ((Date as { isFake?: boolean }).isFake !== true)
    throw new Error("withTestScheduler needs Date faked along with the timers");
  try {
    runWithTestScheduler(continuation);
  } finally {
    if (ownsClock) {
      vi.useRealTimers();
      if (mockedDate !== null) vi.setSystemTime(mockedDate);
    }
  }
}

function runWithTestScheduler(
  continuation: (helpers: OurRunHelpers) => void,
): void {
  const scheduler = new FakeClockTestScheduler((actual, expected) => {
    expect(actual).toStrictEqual(expected);
  });
  const scope = new ObservableScope();
  // we set the test scheduler as a global so that you can watch it in a debugger
  // and get the frame number. e.g. `rxjsTestScheduler?.now()`
  (global as unknown as TestRunnerGlobal).rxjsTestScheduler = scheduler;
  scheduler.run((helpers) =>
    continuation({
      ...helpers,
      scope,
      schedule(marbles, actions) {
        const actionsObservable$ = helpers
          .cold(marbles)
          .pipe(map((value) => actions[value]()));
        const results = Object.fromEntries(
          Object.keys(actions).map((value) => [value, undefined] as const),
        );
        // Run the actions and verify that none of them error
        helpers.expectObservable(actionsObservable$).toBe(marbles, results);
      },
      behavior<T>(
        marbles: string,
        values?: { [marble: string]: T },
        error?: unknown,
      ) {
        // Generate a hot Observable with helpers.hot and use it as a Behavior.
        // To do this, we need to ensure that the initial value emits
        // synchronously upon subscription. The issue is that helpers.hot emits
        // frame 0 of the marble diagram *asynchronously*, only once we return
        // from the continuation, so we need to splice out the initial marble
        // and turn it into a proper initial value.
        const initialMarbleIndex = marbles.search(/[^ ]/);
        if (initialMarbleIndex === -1)
          throw new Error("Behavior must have an initial value");
        const initialMarble = marbles[initialMarbleIndex];
        const initialValue =
          values === undefined ? (initialMarble as T) : values[initialMarble];
        // The remainder of the marble diagram should start on frame 1
        return scope.behavior(
          helpers.hot(
            `-${marbles.slice(initialMarbleIndex + 1)}`,
            values,
            error,
          ),
          initialValue,
        );
      },
    }),
  );
  scope.end();
}

// A run that keeps rescheduling would otherwise never end
const maxStepsPerRun = 100_000;

/**
 * A TestScheduler whose virtual time is vitest's fake clock, so that timers
 * set outside rxjs, and Date, advance in step with the marble diagrams. Raw
 * timers due on a frame run before the rxjs actions due on that frame.
 */
class FakeClockTestScheduler extends TestScheduler {
  public constructor(
    assertDeepEqual: (actual: unknown, expected: unknown) => boolean | void,
  ) {
    super(assertDeepEqual);
    const start = Date.now();
    // Every read of the frame has to see the fake clock, so that an rxjs
    // timer started from a raw timer's callback is scheduled relative to when
    // that callback ran, not to the last rxjs action
    Object.defineProperty(this, "frame", {
      get: () => Date.now() - start,
      set: () => {},
    });
  }

  public override flush(): void {
    // The inherited flush sets up the hot Observables, runs the actions and
    // then checks the expectations. The actions have to take turns with raw
    // timers in time order, so they are run here, and the inherited flush is
    // left with nothing but the expectations to check.
    while (this.hotObservables.length > 0) this.hotObservables.shift()!.setup();
    this.runActions();
    super.flush();
  }

  private runActions(): void {
    const { actions, maxFrames } = this;
    let steps = 0;
    const step = (): void => {
      if (++steps > maxStepsPerRun)
        throw new Error(
          `Still running after ${maxStepsPerRun} timer steps; a timer that keeps rescheduling has to be cleared before the run ends`,
        );
      vi.advanceTimersToNextTimer();
    };
    try {
      for (;;) {
        const action = actions[0];
        if (action === undefined) {
          if (vi.getTimerCount() === 0) break;
          step();
          continue;
        }
        if (action.delay > maxFrames) break;
        if (!this.reach(action, step)) continue;
        actions.shift();
        const error: unknown = action.execute(action.state, action.delay);
        if (error) throw error;
      }
    } catch (error) {
      for (const action of actions.splice(0)) action.unsubscribe();
      throw error;
    }
  }

  /**
   * Brings the clock up to the action's frame, running the raw timers due
   * before or on it. False if one of them queued an action that is due sooner,
   * or took this one back.
   */
  private reach(
    action: (typeof this.actions)[number],
    step: () => void,
  ): boolean {
    const wait = action.delay - this.frame;
    if (vi.getTimerCount() === 0) {
      if (wait > 0) vi.advanceTimersByTime(wait);
      return true;
    }
    // The sentinel stops the clock from running past the frame
    const sentinel = setTimeout(() => {}, wait);
    try {
      do step();
      while (this.frame < action.delay && this.actions[0] === action);
    } finally {
      clearTimeout(sentinel);
    }
    return this.actions[0] === action;
  }
}

interface EmitterMock<T> {
  on: (...args: unknown[]) => T;
  off: (...args: unknown[]) => T;
  addListener: (...args: unknown[]) => T;
  removeListener: (...args: unknown[]) => T;
  emit: (event: string | symbol, ...args: unknown[]) => boolean;
}

export function mockEmitter<T>(): EmitterMock<T> {
  const ee = new EventEmitter();
  return {
    on: ee.on.bind(ee) as unknown as (...args: unknown[]) => T,
    off: ee.off.bind(ee) as unknown as (...args: unknown[]) => T,
    addListener: ee.addListener.bind(ee) as unknown as (
      ...args: unknown[]
    ) => T,
    removeListener: ee.removeListener.bind(ee) as unknown as (
      ...args: unknown[]
    ) => T,
    emit: ee.emit.bind(ee),
  };
}

export const exampleTransport: UnstableLivekitTransport = {
  type: "livekit",
  livekit_service_url: "https://lk.example.org",
};

export function mockRtcMembership(
  user: string | RoomMember,
  deviceId: string,
  customOverwrites?: {
    rtcBackendIdentity?: string;
    /** Every identity the member may have on its transport, where more than one. */
    backendIdentities?: string[];
    callId?: string;
    fociPreferred?: Transport[];
    focusActive?: LivekitFocusSelection;
    membership?: Partial<SessionMembershipData>;
  },
): CallMembership {
  // setup defaults based on overwrites and fallback values.
  const { rtcBackendIdentity, callId, fociPreferred, focusActive, membership } =
    {
      fociPreferred: [exampleTransport],
      focusActive: {
        type: "livekit" as const,
        focus_selection: "multi_sfu" as const,
      },
      callId: "",
      membership: {},
      ...customOverwrites,
    };

  const data: SessionMembershipData = {
    application: "m.call",
    call_id: callId,
    device_id: deviceId,
    foci_preferred: fociPreferred,
    focus_active: focusActive,
    ...membership,
  };
  const userId = typeof user === "string" ? user : user.userId;
  const event = new MatrixEvent({
    sender: userId,
    event_id: `$-ev-${randomUUID()}:example.org`,
    type: EventType.GroupCallMemberPrefix,
    content: data,
  });

  const backendIdentity = rtcBackendIdentity ?? `${userId}:${deviceId}`;
  const cms = new CallMembership(
    event,
    CallMembership.membershipDataFromMatrixEvent(event),
    customOverwrites?.backendIdentities ?? [backendIdentity],
    backendIdentity,
  );
  vi.mocked(cms).getTransport = vi.fn().mockReturnValue(fociPreferred[0]);

  return cms;
}

// Maybe it'd be good to move this to matrix-js-sdk? Our testing needs are
// rather simple, but if one util to mock a member is good enough for us, maybe
// it's useful for matrix-js-sdk consumers in general.
export function mockMatrixRoomMember(
  rtcMembership: CallMembership,
  member: Partial<RoomMember> = {},
): RoomMember {
  return {
    ...mockEmitter(),
    userId: rtcMembership.userId,
    getMxcAvatarUrl(): string | undefined {
      return undefined;
    },
    rawDisplayName: rtcMembership.userId,
    ...member,
  } as RoomMember;
}

/**
 * A room's `getLiveTimeline`, whose forwards state looks up single state
 * events with the given function.
 */
export function mockLiveTimeline(
  getStateEvent: (type: string, stateKey: string) => MatrixEvent | null,
): () => EventTimeline {
  const state = {
    getStateEvents: getStateEvent,
  } as Partial<RoomState> as RoomState;
  return () =>
    ({ getState: () => state }) as Partial<EventTimeline> as EventTimeline;
}

export function mockMatrixRoom(room: Partial<MatrixRoom>): MatrixRoom {
  return {
    ...mockEmitter(),
    getLiveTimeline: mockLiveTimeline(() => null),
    ...room,
  } as Partial<MatrixRoom> as MatrixRoom;
}

/**
 * A track as the SDK hands it out, with spies where a test may look. It
 * carries the local controls too, so that one mock serves either side.
 */
export type MockMediaTrack = Omit<LocalAudioMediaTrack, "kind"> &
  Omit<LocalVideoMediaTrack, "kind"> & { kind: "audio" | "video" };

export function mockMediaTrack(
  track: Partial<MockMediaTrack> = {},
): MockMediaTrack {
  return {
    source: "camera",
    kind: "video",
    id: "track",
    muted$: constant(false),
    encrypted: true,
    stats$: () => constant(undefined),
    isActive$: constant(false),
    audioLevel$: constant(0),
    attach: vi.fn(),
    detach: vi.fn(),
    setAudioContext: vi.fn(),
    setVolume: vi.fn(),
    setEnabled: vi.fn(async (enabled: boolean) => Promise.resolve(enabled)),
    setDevice: vi.fn(async () => Promise.resolve()),
    facingMode$: constant(undefined),
    switchFacingMode: vi.fn(async () => Promise.resolve(undefined)),
    setProcessor: vi.fn(async () => Promise.resolve()),
    ...track,
  };
}

export const mockVideoTrack = (
  track: Partial<MockMediaTrack> = {},
): LocalVideoMediaTrack =>
  mockMediaTrack({ kind: "video", ...track }) as LocalVideoMediaTrack;

export const mockAudioTrack = (
  track: Partial<MockMediaTrack> = {},
): LocalAudioMediaTrack =>
  mockMediaTrack({
    kind: "audio",
    source: "microphone",
    ...track,
  }) as LocalAudioMediaTrack;

/** The tracks a member has, or null while its media has not arrived. */
export type MockTracks = (AudioMediaTrack | VideoMediaTrack)[] | null;

/** Whoever publishes media, known by identity only. */
export function mockRemoteParticipant(
  participant: Partial<RemoteParticipant>,
): RemoteParticipant {
  return {
    isLocal: false,
    ...mockEmitter(),
    ...participant,
  } as RemoteParticipant;
}

export function mockLocalMedia(
  rtcMember: CallMembership,
  roomMember: Partial<RoomMember>,
  tracks: MockTracks,
  mediaDevices: MediaDevices,
  reconnectingReason$: Behavior<CallReconnectingReason | null> = constant(null),
): LocalUserMediaViewModel {
  const member = mockMatrixRoomMember(rtcMember, roomMember);
  return createLocalUserMedia(testScope(), {
    id: "local",
    userId: member.userId,
    rtcBackendIdentity: rtcMember.rtcBackendIdentity,
    member: mockRTCMember(true, {
      membership: rtcMember,
      roomMember,
      tracks$: constant(tracks),
    }),
    encryptionSystem: { kind: E2eeType.PER_PARTICIPANT },
    transport$: constant(exampleTransport),
    mediaDevices,
    reconnectingReason$,
    displayName$: constant(member.rawDisplayName ?? "nodisplayname"),
    mxcAvatarUrl$: constant(member.getMxcAvatarUrl()),
    handRaised$: constant(null),
    reaction$: constant(null),
  });
}

export function mockRemoteMedia(
  rtcMember: CallMembership,
  roomMember: Partial<RoomMember>,
  /** The tracks, or a behavior of them for a test that has them arrive. */
  tracks: MockTracks | Behavior<MockTracks>,
  {
    transport,
    videoPaused$ = constant(false),
    mediaConnection$,
  }: {
    transport?: Transport;
    videoPaused$?: Behavior<boolean>;
    /** The connection the member's media arrives over; none when left out. */
    mediaConnection$?: Behavior<BackendConnection | undefined>;
  } = {
    transport: exampleTransport,
  },
): RemoteUserMediaViewModel {
  const member = mockMatrixRoomMember(rtcMember, roomMember);
  return createRemoteUserMedia(testScope(), {
    id: "remote",
    userId: member.userId,
    rtcBackendIdentity: rtcMember.rtcBackendIdentity,
    member: mockRTCMember(false, {
      membership: rtcMember,
      roomMember,
      tracks$:
        tracks === null || Array.isArray(tracks) ? constant(tracks) : tracks,
      mediaConnection$,
    }),
    encryptionSystem: { kind: E2eeType.PER_PARTICIPANT },
    transport$: constant(transport),
    videoPaused$,
    displayName$: constant(member.rawDisplayName ?? "nodisplayname"),
    mxcAvatarUrl$: constant(member.getMxcAvatarUrl()),
    handRaised$: constant(null),
    reaction$: constant(null),
  });
}

export function mockRemoteScreenShare(
  rtcMember: CallMembership,
  roomMember: Partial<RoomMember>,
  tracks: MockTracks,
): RemoteScreenShareViewModel {
  const member = mockMatrixRoomMember(rtcMember, roomMember);
  return createRemoteScreenShare(testScope(), {
    id: "screenshare",
    userId: member.userId,
    member: mockRTCMember(false, {
      membership: rtcMember,
      roomMember,
      tracks$: constant(tracks),
    }),
    encryptionSystem: { kind: E2eeType.PER_PARTICIPANT },
    transport$: constant(exampleTransport),
    displayName$: constant(member.rawDisplayName ?? "nodisplayname"),
    mxcAvatarUrl$: constant(member.getMxcAvatarUrl()),
  });
}

export interface MockMemberInputs {
  membership: CallMembership;
  roomMember?: Partial<RoomMember>;
  /** Null, the default, is a member whose media has not arrived. */
  tracks$?: Behavior<MockTracks>;
  encryptionError$?: Observable<EncryptionError>;
  transportUrl?: string | undefined;
  /** The member's connection; connected to `transportUrl` when left out. */
  mediaConnection$?: Behavior<BackendConnection | undefined>;
}

/** A member as the client hands it out. */
export function mockRTCMember(
  local: true,
  inputs: MockMemberInputs,
): LocalRTCMember;
export function mockRTCMember(
  local: false,
  inputs: MockMemberInputs,
): RemoteRTCMember;
export function mockRTCMember(
  local: boolean,
  {
    membership,
    roomMember,
    tracks$ = constant(null),
    encryptionError$ = NEVER,
    transportUrl,
    mediaConnection$ = constant(
      transportUrl === undefined
        ? undefined
        : {
            transport: { type: "livekit", livekit_service_url: transportUrl },
            serverName: "example.org",
            state: MediaConnectionState.Connected,
            resolved: undefined,
            quality: null,
          },
    ),
  }: MockMemberInputs,
): LocalRTCMember | RemoteRTCMember {
  const member = mockMatrixRoomMember(membership, roomMember);
  const base = {
    rtcBackendIdentity: membership.rtcBackendIdentity,
    backendIdentities: membership.backendIdentities,
    userId: membership.userId,
    deviceId: membership.deviceId,
    memberId: membership.memberId,
    matrixEventId$: constant(membership.eventId),
    displayName$: constant(member.rawDisplayName ?? membership.userId),
    avatarUrl$: constant(member.getMxcAvatarUrl()),
    mediaConnection$,
    applicationData$: constant(membership.applicationData),
    encryptionError$,
  };
  if (!local) return { ...base, local: false, tracks$ };
  return {
    ...base,
    local: true,
    // The mock tracks carry the local controls, whichever side they stand in for
    tracks$: tracks$ as Behavior<
      (LocalAudioMediaTrack | LocalVideoMediaTrack)[] | null
    >,
  };
}

export interface MockParticipationInputs {
  localMember$?: Behavior<LocalRTCMember | null>;
  remoteMembers$?: Behavior<RemoteRTCMember[]>;
  state$?: Behavior<ParticipationState>;
  keyRotationSuppressed$?: Behavior<boolean>;
  mediaConnections$?: Behavior<BackendConnection[]>;
  allConnectionsQuality$?: Behavior<CombinedConnectionQuality>;
}

/**
 * A participation that does nothing but hold the state a test hands it, in a
 * slot whose members are the same ones without their media.
 */
export function mockRTCParticipation(
  scope: ObservableScope,
  inputs: MockParticipationInputs = {},
): RTCParticipation {
  return mockSlotWithParticipation(scope, inputs).participation;
}

function mockSlotWithParticipation(
  scope: ObservableScope,
  {
    localMember$ = constant(null),
    remoteMembers$ = constant([]),
    state$ = constant<ParticipationState>({ kind: "connected" }),
    keyRotationSuppressed$ = constant(false),
    mediaConnections$ = constant([]),
    allConnectionsQuality$ = constant<CombinedConnectionQuality>("pending"),
  }: MockParticipationInputs,
): { slot: RTCSlot; participation: RTCParticipation } {
  const members$ = scope.behavior<RTCMember[]>(
    combineLatest([localMember$, remoteMembers$], (local, remote) =>
      local === null ? remote : [local, ...remote],
    ),
  );
  const participation$ = new BehaviorSubject<RTCParticipation | null>(null);
  const slot: RTCSlot = {
    roomId: "!room:example.org",
    application: "m.call",
    id: "ROOM",
    status$: constant("open"),
    members$,
    participation$,
    join: vi.fn(() => participation$.value!),
  };
  const participation: RTCParticipation = {
    slot,
    leave: vi.fn(),
    state$,
    localMember$,
    remoteMembers$,
    publish: vi.fn(async (request: PublishRequest) =>
      Promise.resolve(
        request.source === "microphone"
          ? mockAudioTrack()
          : mockVideoTrack({ source: request.source }),
      ),
    ),
    unpublish: vi.fn(async () => Promise.resolve()),
    keyRotationSuppressed$,
    mediaConnections$,
    allConnectionsQuality$,
    setAudioOutputDeviceId: vi.fn(async () => Promise.resolve()),
    setReceiveVideo: vi.fn(),
    sendData: vi.fn(async () => Promise.resolve()),
    data$: NEVER,
  };
  participation$.next(participation);
  return { slot, participation };
}

/** The slot of a `mockRTCParticipation`, whose `join()` returns that participation. */
export function mockRTCSlot(
  scope: ObservableScope,
  inputs: MockParticipationInputs = {},
): RTCSlot {
  return mockSlotWithParticipation(scope, inputs).slot;
}

export function mockConfig(
  config: Partial<ResolvedConfigOptions> = {},
): MockInstance<() => ResolvedConfigOptions> {
  const spy = vi.spyOn(Config, "get").mockReturnValue({
    ...DEFAULT_CONFIG,
    ...config,
    default_server_config: {
      ["m.homeserver"]: {
        base_url: "http://localhost:8008",
        server_name: "localhost",
      },
    },
  });
  // simulate loading the config
  vi.spyOn(Config, "init").mockResolvedValue(void 0);
  return spy;
}

export class MockRTCSession extends TypedEventEmitter<
  MatrixRTCSessionEvent | MembershipManagerEvent | KeyTransportEvents,
  KeyTransportEventsHandlerMap &
    MatrixRTCSessionEventHandlerMap &
    MembershipManagerEventHandlerMap
> {
  public asMockedSession(): MockedObject<MatrixRTCSession> {
    const session = this as unknown as MockedObject<MatrixRTCSession>;

    session.reemitEncryptionKeys = vi
      .fn<() => void>()
      .mockReturnValue(undefined);

    return session;
  }

  public readonly statistics = {
    counters: {},
  };

  public leave: ReturnType<typeof vitest.fn> = vitest
    .fn()
    .mockResolvedValue(undefined);

  public stop: ReturnType<typeof vitest.fn> = vitest
    .fn()
    .mockResolvedValue(undefined);

  public constructor(
    public readonly room: Room,
    public memberships: CallMembership[] = [],
  ) {
    super();
  }

  public joined = true;
  public isJoined(): boolean {
    return this.joined;
  }

  public slotDescription = { application: "m.call", id: "ROOM" };
  /** The slot event's content; undefined while the room has none. */
  public rtcSlot: ReturnType<MatrixRTCSession["getRtcSlot"]> = undefined;
  public getRtcSlot(): ReturnType<MatrixRTCSession["getRtcSlot"]> {
    return this.rtcSlot;
  }

  public isKeyRotationSuppressed = false;

  public withMemberships(
    rtcMembers$: Behavior<Partial<CallMembership>[]>,
  ): MockRTCSession {
    rtcMembers$.subscribe((m) => {
      const old = this.memberships;
      this.memberships = m as CallMembership[];
      this.emit(
        MatrixRTCSessionEvent.MembershipsChanged,
        old,
        this.memberships,
      );
    });

    return this;
  }

  public updateCallIntent: ReturnType<typeof vitest.fn> = vitest
    .fn()
    .mockImplementation(async () => Promise.resolve());

  private _membershipStatus = Status.Connected;
  public get membershipStatus(): Status {
    return this._membershipStatus;
  }
  public set membershipStatus(value: Status) {
    const prev = this._membershipStatus;
    this._membershipStatus = value;
    if (value !== prev)
      this.emit(MembershipManagerEvent.StatusChanged, prev, value);
  }

  private _probablyLeft = false;
  public get probablyLeft(): boolean {
    return this._probablyLeft;
  }
  public set probablyLeft(value: boolean) {
    const prev = this._probablyLeft;
    this._probablyLeft = value;
    if (value !== prev) this.emit(MembershipManagerEvent.ProbablyLeft, value);
  }

  public async join(): Promise<void> {
    return Promise.resolve();
  }
}

export const deviceStub = {
  available$: constant(new Map<never, never>()),
  selected$: constant(undefined),
  select(): void {},
};

/** A device the app may always use. */
export function mockDevicePermission(): DevicePermission {
  return {
    denied$: constant(false),
    known$: constant(true),
  };
}

export function mockMediaDevices(data: Partial<MediaDevices>): MediaDevices {
  return {
    requestDeviceNames: () => {},
    audioInput: deviceStub,
    audioOutput: deviceStub,
    videoInput: deviceStub,
    permissions: {
      microphone: mockDevicePermission(),
      camera: mockDevicePermission(),
    },
    ...data,
  } as MediaDevices;
}

export function mockMuteStates(): MuteStates {
  return new MuteStates(
    testScope(),
    mockMediaDevices({}),
    { audioEnabled: false, videoEnabled: false },
    nullHostBridge,
  );
}

export interface StubbedCapture {
  getUserMedia: Mock;
  /** Grants the microphone, as the browser does once permission is given. */
  grant: () => void;
  track: { stop: Mock };
  contexts: { close: Mock }[];
  /** Runs the pending animation frames, in order. */
  drawFrames: (count: number) => void;
  /** Sets the microphone's loudness from the next frame, 0 to 1. */
  speak: (amplitude: number) => void;
}

/**
 * Stubs the capture and Web Audio APIs, with the grant and the animation
 * frames driven by the test. Undo with {@link restoreAudioCapture}.
 */
export function stubAudioCapture(): StubbedCapture {
  const track = { stop: vi.fn() };
  const contexts: { close: Mock }[] = [];
  let grant = (): void => {};
  const granted = new Promise<MediaStream>((resolve) => {
    grant = (): void =>
      resolve({ getTracks: () => [track] } as unknown as MediaStream);
  });

  const frames: FrameRequestCallback[] = [];
  let amplitude = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.stubGlobal(
    "AudioContext",
    class {
      public readonly state = "running";
      public readonly close = vi.fn();
      public constructor() {
        contexts.push(this);
      }
      public createAnalyser(): object {
        return {
          fftSize: 1024,
          getByteTimeDomainData: (samples: Uint8Array): void => {
            // Silence is the midpoint of the range; a zeroed buffer reads as full scale.
            if (amplitude <= 0) {
              samples.fill(128);
              return;
            }
            const peak = Math.round(Math.min(1, amplitude) * 127);
            for (let i = 0; i < samples.length; i++)
              samples[i] = 128 + (i % 2 ? peak : -peak);
          },
        };
      }
      public createMediaStreamSource(): object {
        return { connect: (): void => {} };
      }
    },
  );
  // Only this property: replacing navigator loses getters like userAgent.
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: vi.fn().mockReturnValue(granted) },
  });

  return {
    getUserMedia: navigator.mediaDevices.getUserMedia as unknown as Mock,
    grant: () => grant(),
    track,
    contexts,
    drawFrames: (count): void => {
      for (let i = 0; i < count; i++) frames.shift()?.(i);
    },
    speak: (next): void => {
      amplitude = next;
    },
  };
}

const realMediaDevices = Object.getOwnPropertyDescriptor(
  navigator,
  "mediaDevices",
);

/** Undoes {@link stubAudioCapture}. */
export function restoreAudioCapture(): void {
  vi.unstubAllGlobals();
  if (realMediaDevices === undefined) {
    Reflect.deleteProperty(navigator, "mediaDevices");
  } else {
    Object.defineProperty(navigator, "mediaDevices", realMediaDevices);
  }
}
