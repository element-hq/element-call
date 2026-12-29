/*
Copyright 2025 Element Creations Ltd.
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import EventEmitter from "events";
import fetchMock from "fetch-mock";
import {
  ConnectionError,
  ConnectionQuality,
  type LocalParticipant,
  ParticipantEvent,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
  type Room as LivekitRoom,
  RoomEvent,
  Track,
  ConnectionState as LivekitConnectionState,
  VideoQuality,
} from "livekit-client";
import { MatrixError } from "matrix-js-sdk";
import { logger, type Logger } from "matrix-js-sdk/lib/logger";
import {
  type LivekitGetTokenResponse,
  type UnstableLivekitTransport,
} from "matrix-js-sdk/lib/matrixrtc";
import { BehaviorSubject } from "rxjs";
import {
  afterEach,
  describe,
  expect,
  it,
  type MockedObject,
  onTestFinished,
  vi,
} from "vitest";

import {
  LivekitConnectionError,
  MatrixRTCError,
  NoMatrix2AuthorizationService,
} from "../../errors";
import { ObservableScope } from "../../reactive/ObservableScope";
import { ownMemberMock } from "../../utils/test";
import { testJWTToken } from "../../utils/test-fixtures";
import { MediaConnectionState } from "../api";
import { type ClientGetTokenParts, type ClientOpenIDParts } from "./auth";
import {
  Connection,
  type ConnectionState,
  type ConnectionOpts,
} from "./Connection.ts";
import { mockRemoteParticipant } from "./test";

let testScope: ObservableScope;

let client: MockedObject<ClientGetTokenParts & ClientOpenIDParts>;

let fakeLivekitRoom: MockedObject<LivekitRoom>;
let receiveVideo$: BehaviorSubject<boolean>;

let localParticipantEventEmiter: EventEmitter;
let fakeLocalParticipant: MockedObject<LocalParticipant>;

const ROOM_ID = "!roomID:example.org";
const SLOT_ID = "m.call#ROOM";
const FIREFOX_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:147.0) Gecko/20100101 Firefox/147.0";
const CHROME_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

const url = "wss://matrix-rtc.m.localhost/livekit/sfu";
const transport: UnstableLivekitTransport = { type: "livekit", url };

/** The options of a subscriber connection to `transport`. */
function connectionOpts(): ConnectionOpts {
  return {
    client,
    flow: { kind: "csApi", url },
    onCsApiMissing: vi.fn(),
    roomId: ROOM_ID,
    slotId: SLOT_ID,
    role: "subscriber",
    transport,
    serverName: "m.localhost",
    scope: testScope,
    ownMembershipIdentity: ownMemberMock,
    receiveVideo$,
    livekitRoomFactory: () => fakeLivekitRoom,
  };
}

function setupTest(): void {
  testScope = new ObservableScope();
  receiveVideo$ = new BehaviorSubject(true);
  client = vi.mocked<ClientGetTokenParts & ClientOpenIDParts>({
    getOpenIdToken: vi.fn().mockResolvedValue({
      access_token: "rYsmGUEwNjKgJYyeNUkZseJN",
      token_type: "Bearer",
      matrix_server_name: "example.org",
      expires_in: 3600,
    }),
    getLivekitToken: vi.fn().mockResolvedValue({ jwt: testJWTToken }),
  });

  localParticipantEventEmiter = new EventEmitter();

  fakeLocalParticipant = vi.mocked<LocalParticipant>({
    identity: "@me:example.org",
    isMicrophoneEnabled: vi.fn().mockReturnValue(true),
    getTrackPublication: vi.fn().mockReturnValue(undefined),
    on: localParticipantEventEmiter.on.bind(localParticipantEventEmiter),
    off: localParticipantEventEmiter.off.bind(localParticipantEventEmiter),
    addListener: localParticipantEventEmiter.addListener.bind(
      localParticipantEventEmiter,
    ),
    removeListener: localParticipantEventEmiter.removeListener.bind(
      localParticipantEventEmiter,
    ),
    removeAllListeners: localParticipantEventEmiter.removeAllListeners.bind(
      localParticipantEventEmiter,
    ),
  } as unknown as LocalParticipant);

  const fakeRoomEventEmitter = new EventEmitter();
  fakeLivekitRoom = vi.mocked<LivekitRoom>({
    connect: vi.fn(),
    disconnect: vi.fn(),
    remoteParticipants: new Map(),
    localParticipant: fakeLocalParticipant,
    state: LivekitConnectionState.Disconnected,
    on: fakeRoomEventEmitter.on.bind(fakeRoomEventEmitter),
    off: fakeRoomEventEmitter.off.bind(fakeRoomEventEmitter),
    addListener: fakeRoomEventEmitter.addListener.bind(fakeRoomEventEmitter),
    removeListener:
      fakeRoomEventEmitter.removeListener.bind(fakeRoomEventEmitter),
    removeAllListeners:
      fakeRoomEventEmitter.removeAllListeners.bind(fakeRoomEventEmitter),
    setE2EEEnabled: vi.fn().mockResolvedValue(undefined),
    emit: (eventName: string | symbol, ...args: unknown[]) => {
      fakeRoomEventEmitter.emit(eventName, ...args);
    },
  } as unknown as LivekitRoom);
}

function setupRemoteConnection(): Connection {
  const opts = connectionOpts();

  fakeLivekitRoom.connect.mockImplementation(async (): Promise<void> => {
    const changeEv = RoomEvent.ConnectionStateChanged;

    fakeLivekitRoom.state = LivekitConnectionState.Connecting;
    fakeLivekitRoom.emit(changeEv, fakeLivekitRoom.state);
    fakeLivekitRoom.state = LivekitConnectionState.Connected;
    fakeLivekitRoom.emit(changeEv, fakeLivekitRoom.state);

    return Promise.resolve();
  });

  return new Connection(opts, logger);
}

function mockUserAgent(userAgent: string): void {
  const spy = vi
    .spyOn(navigator, "userAgent", "get")
    .mockReturnValue(userAgent);
  onTestFinished(() => spy.mockRestore());
}

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  fetchMock.reset();
});

describe("Start connection states", () => {
  it("start in initialized state", () => {
    setupTest();

    const opts = connectionOpts();
    const connection = new Connection(opts, logger);

    expect(connection.state$.getValue()).toEqual({ state: "initialized" });
  });

  it("fail to get SFU token then error state", async () => {
    setupTest();
    vi.useFakeTimers();

    const opts = connectionOpts();

    const connection = new Connection(opts, logger);

    const capturedStates: ConnectionState[] = [];
    const s = connection.state$.subscribe((value) => {
      capturedStates.push(value);
    });
    onTestFinished(() => s.unsubscribe());

    const deferred = Promise.withResolvers<LivekitGetTokenResponse>();

    client.getLivekitToken.mockImplementation(
      async (): Promise<LivekitGetTokenResponse> => {
        return await deferred.promise;
      },
    );

    connection.start().catch(() => {
      // expected to throw
    });

    let capturedState = capturedStates.pop();
    expect(capturedState).toBeDefined();
    expect(capturedState).toEqual({ state: "authenticating" });

    deferred.reject(new MatrixRTCError("Failed to get token"));

    await vi.runAllTimersAsync();

    capturedState = capturedStates.pop();
    if (capturedState?.state === "error") {
      expect(capturedState.error.message).toEqual("Failed to get token");
      expect(connection.transport).toEqual(transport);
    } else {
      expect.fail(
        "Expected error state but got " + JSON.stringify(capturedState),
      );
    }
  });

  it("fail to get JWT token and error state", async () => {
    setupTest();
    vi.useFakeTimers();

    const opts = connectionOpts();

    const connection = new Connection(opts, logger);

    const capturedStates: ConnectionState[] = [];
    const s = connection.state$.subscribe((value) => {
      capturedStates.push(value);
    });
    onTestFinished(() => s.unsubscribe());

    const deferredSFU = Promise.withResolvers<void>();
    client.getLivekitToken.mockImplementation(async () => {
      await deferredSFU.promise;
      throw new MatrixError(
        {
          errcode: "M_LOOKUP_FAILED",
          error: "Failed to look up user info from homeserver",
        },
        500,
      );
    });

    connection.start().catch(() => {
      // expected to throw
    });

    let capturedState = capturedStates.pop();
    expect(capturedState).toBeDefined();
    expect(capturedState).toEqual({ state: "authenticating" });

    deferredSFU.resolve();
    await vi.runAllTimersAsync();

    capturedState = capturedStates.pop();

    if (
      capturedState?.state === "error" &&
      capturedState.error.cause instanceof Error
    ) {
      expect(capturedState.error.cause.message).toContain(
        "Failed to look up user info from homeserver",
      );
      expect(connection.transport).toEqual(transport);
    } else {
      expect.fail(
        "Expected error state but got " + JSON.stringify(capturedState),
      );
    }
  });

  it("fail to connect to livekit error state", async () => {
    setupTest();
    vi.useFakeTimers();

    const opts = connectionOpts();

    const connection = new Connection(opts, logger);

    const capturedStates: ConnectionState[] = [];
    const s = connection.state$.subscribe((value) => {
      capturedStates.push(value);
    });
    onTestFinished(() => s.unsubscribe());

    const deferredSFU = Promise.withResolvers<void>();
    fakeLivekitRoom.connect.mockImplementation(async () => {
      await deferredSFU.promise;
      throw new Error("Failed to connect to livekit");
    });

    connection.start().catch(() => {
      // expected to throw
    });

    let capturedState = capturedStates.pop();
    expect(capturedState).toBeDefined();

    expect(capturedState).toEqual({ state: "authenticating" });

    deferredSFU.resolve();
    await vi.runAllTimersAsync();

    capturedState = capturedStates.pop();

    if (
      capturedState?.state === "error" &&
      capturedState.error.cause instanceof Error
    ) {
      expect(capturedState.error.cause.message).toContain(
        "Failed to connect to livekit",
      );
      expect(connection.transport).toEqual(transport);
    } else {
      expect.fail(
        "Expected FailedToStart state but got " + JSON.stringify(capturedState),
      );
    }
  });

  it("connection states happy path", async () => {
    vi.useFakeTimers();
    setupTest();

    const connection = setupRemoteConnection();

    const capturedStates: ConnectionState[] = [];
    const s = connection.state$.subscribe((value) => {
      capturedStates.push(value);
    });
    onTestFinished(() => s.unsubscribe());

    await connection.start();
    await vi.runAllTimersAsync();

    const initialState = capturedStates.shift();
    expect(initialState).toEqual({ state: "initialized" });
    const fetchingState = capturedStates.shift();
    expect(fetchingState).toEqual({ state: "authenticating" });
    const disconnectedState = capturedStates.shift();
    expect(disconnectedState).toEqual({
      state: "authenticated",
      livekitState: LivekitConnectionState.Disconnected,
    });
    const connectingState = capturedStates.shift();
    expect(connectingState).toEqual({
      state: "authenticated",
      livekitState: LivekitConnectionState.Connecting,
    });
    const connectedState = capturedStates.shift();
    expect(connectedState).toEqual({
      state: "authenticated",
      livekitState: LivekitConnectionState.Connected,
    });
  });

  it("authenticates a publisher on a livekit_service_url transport through the JWT service", async () => {
    setupTest();
    const serviceUrl = "https://matrix-rtc.example.org/livekit/jwt";
    fetchMock.post(`${serviceUrl}/sfu/get`, {
      status: 200,
      body: { url: "wss://sfu", jwt: testJWTToken },
    });
    fakeLivekitRoom.connect.mockResolvedValue(undefined);
    const connection = new Connection(
      {
        ...connectionOpts(),
        role: "publisher",
        transport: { type: "livekit", livekit_service_url: serviceUrl },
        flow: { kind: "openID", serviceUrl },
      },
      logger,
    );

    await connection.start();

    expect(client.getLivekitToken).not.toHaveBeenCalled();
    expect(fetchMock.called(`${serviceUrl}/sfu/get`)).toBe(true);
    expect(fakeLivekitRoom.connect).toHaveBeenCalledWith(
      "wss://sfu",
      testJWTToken,
      { autoSubscribe: true },
    );
    expect(connection.livekitAlias).toBe("!example_room_id");
  });

  it.each([
    ["reports", "publisher", 1],
    // A 404 there, once we publish through the API, is not the API missing
    ["does not report", "subscriber", 0],
  ] as const)(
    "%s the CS API missing as a %s where the homeserver lacks the endpoint",
    async (_what, role, reports) => {
      setupTest();
      const opts = { ...connectionOpts(), role };
      client.getLivekitToken.mockRejectedValue(
        new MatrixError({ errcode: "M_UNRECOGNIZED" }, 404),
      );
      const connection = new Connection(opts, logger);

      await expect(connection.start()).rejects.toThrow(
        expect.any(NoMatrix2AuthorizationService),
      );
      expect(opts.onCsApiMissing).toHaveBeenCalledTimes(reports);
      expect(connection.state$.value.state).toBe("error");
    },
  );

  it("does not show as failed when reporting the CS API missing gets it stopped", async () => {
    setupTest();
    fakeLivekitRoom.disconnect.mockResolvedValue(undefined);
    client.getLivekitToken.mockRejectedValue(
      new MatrixError({ errcode: "M_UNRECOGNIZED" }, 404),
    );
    const connection: Connection = new Connection(
      {
        ...connectionOpts(),
        role: "publisher",
        onCsApiMissing: () => void connection.stop(),
      },
      logger,
    );

    await connection.start();
    await vi.waitFor(() =>
      expect(connection.state$.value).toEqual({ state: "stopped" }),
    );
  });

  it("does not report the CS API missing where the homeserver refuses the request", async () => {
    setupTest();
    const opts = { ...connectionOpts(), role: "publisher" as const };
    client.getLivekitToken.mockRejectedValue(
      new MatrixError({ errcode: "M_FORBIDDEN" }, 403),
    );
    const connection = new Connection(opts, logger);

    await expect(connection.start()).rejects.toThrow();
    expect(opts.onCsApiMissing).not.toHaveBeenCalled();
  });

  it("retries a join that failed on the WebSocket in Firefox", async () => {
    setupTest();
    mockUserAgent(FIREFOX_USER_AGENT);
    const connection = setupRemoteConnection();
    const capturedStates: ConnectionState[] = [];
    const s = connection.state$.subscribe((value) => {
      capturedStates.push(value);
    });
    onTestFinished(() => s.unsubscribe());
    const firstJoin = Promise.withResolvers<void>();
    fakeLivekitRoom.connect.mockReturnValueOnce(firstJoin.promise);

    const started = connection.start();
    await vi.waitFor(() => expect(fakeLivekitRoom.connect).toHaveBeenCalled());
    expect(fakeLivekitRoom.connect).toHaveBeenCalledTimes(1);
    firstJoin.reject(ConnectionError.websocket("WS closed unexpectedly"));
    await started;

    expect(fakeLivekitRoom.connect).toHaveBeenCalledTimes(2);
    expect(capturedStates.at(-1)).toEqual({
      state: "authenticated",
      livekitState: LivekitConnectionState.Connected,
    });
    expect(capturedStates.some((st) => st.state === "error")).toBe(false);
  });

  it("retries a join in Firefox only once", async () => {
    setupTest();
    mockUserAgent(FIREFOX_USER_AGENT);
    const connection = setupRemoteConnection();
    fakeLivekitRoom.connect.mockRejectedValue(
      ConnectionError.websocket("WS closed unexpectedly"),
    );

    await expect(connection.start()).rejects.toThrow(LivekitConnectionError);

    expect(fakeLivekitRoom.connect).toHaveBeenCalledTimes(2);
  });

  it("does not retry a join that failed for another reason in Firefox", async () => {
    setupTest();
    mockUserAgent(FIREFOX_USER_AGENT);
    const connection = setupRemoteConnection();
    fakeLivekitRoom.connect.mockRejectedValueOnce(
      ConnectionError.serverUnreachable("server was not reachable"),
    );

    await expect(connection.start()).rejects.toThrow(LivekitConnectionError);

    expect(fakeLivekitRoom.connect).toHaveBeenCalledTimes(1);
  });

  it("does not retry a join that failed on the WebSocket in other browsers", async () => {
    setupTest();
    mockUserAgent(CHROME_USER_AGENT);
    const connection = setupRemoteConnection();
    fakeLivekitRoom.connect.mockRejectedValueOnce(
      ConnectionError.websocket("WS closed unexpectedly"),
    );

    await expect(connection.start()).rejects.toThrow(LivekitConnectionError);

    expect(fakeLivekitRoom.connect).toHaveBeenCalledTimes(1);
  });

  it("does not retry a join in Firefox once stopped", async () => {
    setupTest();
    mockUserAgent(FIREFOX_USER_AGENT);
    const connection = setupRemoteConnection();
    const firstJoin = Promise.withResolvers<void>();
    fakeLivekitRoom.connect.mockReturnValueOnce(firstJoin.promise);
    fakeLivekitRoom.disconnect.mockResolvedValue(undefined);

    const started = connection.start();
    await vi.waitFor(() => expect(fakeLivekitRoom.connect).toHaveBeenCalled());
    const stopping = connection.stop();
    firstJoin.reject(ConnectionError.websocket("WS closed unexpectedly"));
    await stopping;

    await expect(started).resolves.toBeUndefined();
    expect(fakeLivekitRoom.connect).toHaveBeenCalledTimes(1);
  });

  it("stopping while connecting does not report an error", async () => {
    setupTest();
    const connection = setupRemoteConnection();

    const capturedStates: ConnectionState[] = [];
    const s = connection.state$.subscribe((value) => {
      capturedStates.push(value);
    });
    onTestFinished(() => s.unsubscribe());

    // livekit-client rejects a pending connect() when disconnect() is called.
    const pendingConnect = Promise.withResolvers<void>();
    fakeLivekitRoom.connect.mockReturnValue(pendingConnect.promise);
    fakeLivekitRoom.disconnect.mockResolvedValue(undefined);

    const started = connection.start();
    await vi.waitFor(() => expect(fakeLivekitRoom.connect).toHaveBeenCalled());
    const stopping = connection.stop();
    pendingConnect.reject(new Error("Client initiated disconnect"));
    await stopping;

    // start() resolves rather than rejecting (it is not awaited by the caller,
    // so a rejection would be unhandled).
    await expect(started).resolves.toBeUndefined();
    expect(capturedStates.at(-1)).toEqual({ state: "stopped" });
    expect(capturedStates.some((st) => st.state === "error")).toBe(false);
  });

  it("shutting down the scope should stop the connection", async () => {
    setupTest();
    vi.useFakeTimers();

    const connection = setupRemoteConnection();
    await connection.start();

    const stopSpy = vi.spyOn(connection, "stop");
    testScope.end();

    expect(stopSpy).toHaveBeenCalled();
    expect(fakeLivekitRoom.disconnect).toHaveBeenCalled();
  });
});

describe("remote participants", () => {
  it("emits the list of remote participants", () => {
    setupTest();

    const connection = setupRemoteConnection();

    const observedParticipants: RemoteParticipant[][] = [];
    const s = connection.remoteParticipants$.subscribe((participants) => {
      observedParticipants.push(participants);
    });
    onTestFinished(() => s.unsubscribe());
    // The remoteParticipants$ observable is derived from the current members of the
    // livekitRoom and the rtc membership in order to publish the members that are publishing
    // on this connection.

    let participants: RemoteParticipant[] = [
      mockRemoteParticipant({ identity: "@alice:example.org:DEV000" }),
      mockRemoteParticipant({ identity: "@bob:example.org:DEV111" }),
      mockRemoteParticipant({ identity: "@carol:example.org:DEV222" }),
      // Mock Dan to have no published tracks. We want him to still show show up
      // in the participants list.
      mockRemoteParticipant({
        identity: "@dan:example.org:DEV333",
        getTrackPublication: () => undefined,
        getTrackPublications: () => [],
      }),
    ];

    // Let's simulate 3 members on the livekitRoom
    vi.spyOn(fakeLivekitRoom, "remoteParticipants", "get").mockImplementation(
      () => new Map(participants.map((p) => [p.identity, p])),
    );

    participants.forEach((p) =>
      fakeLivekitRoom.emit(RoomEvent.ParticipantConnected, p),
    );

    // At this point there should be ~~no~~ publishers
    // We do have publisher now, since we do not filter for publishers anymore (to also have participants with only data tracks)
    // The filtering we do is just based on the matrixRTC member events.
    expect(observedParticipants.pop()!.length).toEqual(4);

    participants = [
      mockRemoteParticipant({ identity: "@alice:example.org:DEV000" }),
      mockRemoteParticipant({ identity: "@bob:example.org:DEV111" }),
      mockRemoteParticipant({ identity: "@carol:example.org:DEV222" }),
      mockRemoteParticipant({ identity: "@dan:example.org:DEV333" }),
    ];
    participants.forEach((p) =>
      fakeLivekitRoom.emit(RoomEvent.ParticipantConnected, p),
    );

    // At this point there should be no publishers
    expect(observedParticipants.pop()!.length).toEqual(4);
  });

  it("should be scoped to parent scope", (): void => {
    setupTest();

    const connection = setupRemoteConnection();

    let observedParticipants: RemoteParticipant[][] = [];
    const s = connection.remoteParticipants$.subscribe((participants) => {
      observedParticipants.push(participants);
    });
    onTestFinished(() => s.unsubscribe());

    let participants: RemoteParticipant[] = [
      mockRemoteParticipant({ identity: "@bob:example.org:DEV111" }),
    ];

    // Let's simulate 3 members on the livekitRoom
    vi.spyOn(fakeLivekitRoom, "remoteParticipants", "get").mockImplementation(
      () => new Map(participants.map((p) => [p.identity, p])),
    );

    for (const participant of participants) {
      fakeLivekitRoom.emit(RoomEvent.ParticipantConnected, participant);
    }

    // We should have bob as a participant now
    const ps = observedParticipants.pop();
    expect(ps?.length).toEqual(1);
    expect(ps?.[0]?.identity).toEqual("@bob:example.org:DEV111");

    // end the parent scope
    testScope.end();
    observedParticipants = [];

    // SHOULD NOT emit any more participants as the scope is ended
    participants = participants.filter(
      (p) => p.identity !== "@bob:example.org:DEV111",
    );

    fakeLivekitRoom.emit(
      RoomEvent.ParticipantDisconnected,
      mockRemoteParticipant({ identity: "@bob:example.org:DEV111" }),
    );

    expect(observedParticipants.length).toEqual(0);
  });
});

describe("receiving video", () => {
  it("connects without subscribing while video is not received", async () => {
    setupTest();
    receiveVideo$.next(false);
    const connection = setupRemoteConnection();

    await connection.start();

    expect(fakeLivekitRoom.connect).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      { autoSubscribe: false },
    );
  });

  it("subscribes audio and not video as tracks are published", () => {
    setupTest();
    receiveVideo$.next(false);
    new Connection(connectionOpts(), logger);
    const { bob, publications } = remoteParticipantWithTracks(undefined);

    for (const publication of Object.values(publications))
      fakeLivekitRoom.emit(RoomEvent.TrackPublished, publication, bob);

    expect(subscriptions(publications)).toEqual(CAMERAS_UNSUBSCRIBED);
  });

  it("unsubscribes the video of a participant who connects while video is not received", () => {
    setupTest();
    receiveVideo$.next(false);
    new Connection(connectionOpts(), logger);
    // Published under autoSubscribe, as after a full reconnect
    const { bob, publications } = remoteParticipantWithTracks(undefined);

    fakeLivekitRoom.emit(RoomEvent.ParticipantConnected, bob);

    expect(subscriptions(publications)).toEqual(CAMERAS_UNSUBSCRIBED);
  });

  it.each([RoomEvent.Connected, RoomEvent.Reconnected])(
    "sweeps every remote publication on %s",
    (event) => {
      setupTest();
      receiveVideo$.next(false);
      new Connection(connectionOpts(), logger);
      const { publications } = remoteParticipantWithTracks(undefined);

      fakeLivekitRoom.emit(event);

      expect(subscriptions(publications)).toEqual(CAMERAS_UNSUBSCRIBED);
    },
  );

  it("follows every change of the choice, without resending what is already asked", () => {
    setupTest();
    new Connection(connectionOpts(), logger);
    const { publications } = remoteParticipantWithTracks(undefined);

    receiveVideo$.next(false);
    expect(subscriptions(publications)).toEqual(CAMERAS_UNSUBSCRIBED);
    expect(publications.microphone.setSubscribed).not.toHaveBeenCalled();

    receiveVideo$.next(true);
    expect(subscriptions(publications)).toEqual(ALL_SUBSCRIBED);
  });

  it("subscribes video again on a connection made while video was not received", () => {
    setupTest();
    receiveVideo$.next(false);
    new Connection(connectionOpts(), logger);
    // Published under autoSubscribe: false
    const { publications } = remoteParticipantWithTracks(false);
    fakeLivekitRoom.emit(RoomEvent.Connected);
    expect(subscriptions(publications)).toEqual(CAMERAS_UNSUBSCRIBED);

    receiveVideo$.next(true);

    expect(subscriptions(publications)).toEqual(ALL_SUBSCRIBED);
  });

  it("receives a screen share at its lowest layer while video is not received", () => {
    setupTest();
    receiveVideo$.next(false);
    new Connection(connectionOpts(), logger);
    // Published under autoSubscribe: false
    const { publications } = remoteParticipantWithTracks(false);

    fakeLivekitRoom.emit(RoomEvent.Connected);

    expect(publications.screenShare.isDesired).toBe(true);
    expect(publications.screenShare.quality).toBe(VideoQuality.LOW);
    expect(publications.camera.setVideoQuality).not.toHaveBeenCalled();
  });

  it("lifts the cap on screen shares when video is received again", () => {
    setupTest();
    new Connection(connectionOpts(), logger);
    const { publications } = remoteParticipantWithTracks(undefined);

    receiveVideo$.next(false);
    expect(publications.screenShare.quality).toBe(VideoQuality.LOW);

    receiveVideo$.next(true);
    expect(publications.screenShare.quality).toBe(VideoQuality.HIGH);
    expect(publications.screenShare.setSubscribed).not.toHaveBeenCalled();
  });

  it("caps the screen shares a full reconnect recreates", () => {
    setupTest();
    receiveVideo$.next(false);
    new Connection(connectionOpts(), logger);
    remoteParticipantWithTracks(undefined);
    fakeLivekitRoom.remoteParticipants.clear();
    const { publications } = remoteParticipantWithTracks(undefined);

    fakeLivekitRoom.emit(RoomEvent.Reconnected);

    expect(publications.screenShare.quality).toBe(VideoQuality.LOW);
  });

  it("asks again on Reconnected for video whose subscription never arrived", () => {
    setupTest();
    new Connection(connectionOpts(), logger);
    const { publications } = remoteParticipantWithTracks(undefined);
    receiveVideo$.next(false);
    receiveVideo$.next(true);
    publications.camera.setSubscribed.mockClear();

    fakeLivekitRoom.emit(RoomEvent.Reconnected);

    expect(publications.camera.setSubscribed).toHaveBeenCalledExactlyOnceWith(
      true,
    );
    expect(publications.microphone.setSubscribed).not.toHaveBeenCalled();
  });

  it("stops following the choice once its scope ends", () => {
    setupTest();
    new Connection(connectionOpts(), logger);
    const { publications } = remoteParticipantWithTracks(undefined);
    testScope.end();

    receiveVideo$.next(false);
    fakeLivekitRoom.emit(RoomEvent.Reconnected);

    expect(subscriptions(publications)).toEqual(ALL_SUBSCRIBED);
  });
});

const CAMERAS_UNSUBSCRIBED = {
  microphone: true,
  camera: false,
  screenShare: true,
  screenShareAudio: true,
};
const ALL_SUBSCRIBED = {
  microphone: true,
  camera: true,
  screenShare: true,
  screenShareAudio: true,
};

type MockPublication = RemoteTrackPublication & {
  setSubscribed: ReturnType<typeof vi.fn>;
  setVideoQuality: ReturnType<typeof vi.fn>;
  quality: VideoQuality | undefined;
};
type Publications = Record<keyof typeof ALL_SUBSCRIBED, MockPublication>;

/**
 * Bob in the room with a microphone, a camera and a screen share with audio,
 * each with the subscription LiveKit gave it: undefined under autoSubscribe.
 */
function remoteParticipantWithTracks(subscribed: boolean | undefined): {
  bob: RemoteParticipant;
  publications: Publications;
} {
  const publications: Publications = {
    microphone: mockPublication(
      Track.Kind.Audio,
      Track.Source.Microphone,
      subscribed,
    ),
    camera: mockPublication(Track.Kind.Video, Track.Source.Camera, subscribed),
    screenShare: mockPublication(
      Track.Kind.Video,
      Track.Source.ScreenShare,
      subscribed,
    ),
    screenShareAudio: mockPublication(
      Track.Kind.Audio,
      Track.Source.ScreenShareAudio,
      subscribed,
    ),
  };
  const bob = mockRemoteParticipant({
    identity: "@bob:example.org:DEV111",
    trackPublications: new Map(
      Object.entries(publications) as [string, RemoteTrackPublication][],
    ),
  });
  fakeLivekitRoom.remoteParticipants.set(bob.identity, bob);
  return { bob, publications };
}

function mockPublication(
  kind: Track.Kind,
  source: Track.Source,
  subscribed: boolean | undefined,
): MockPublication {
  const publication = {
    kind,
    source,
    subscribed,
    // Whether the SFU delivers the track, which asking for it does not change
    isSubscribed: subscribed !== false,
    quality: undefined as VideoQuality | undefined,
    get isDesired(): boolean {
      return this.subscribed !== false;
    },
    setSubscribed: vi.fn((value: boolean) => {
      publication.subscribed = value;
      if (!value) publication.isSubscribed = false;
    }),
    // As LiveKit, which ignores it on a publication not subscribed
    setVideoQuality: vi.fn((value: VideoQuality) => {
      if (publication.isDesired) publication.quality = value;
    }),
  };
  return publication as unknown as MockPublication;
}

function subscriptions(
  publications: Publications,
): Record<keyof Publications, boolean> {
  return Object.fromEntries(
    Object.entries(publications).map(([name, publication]) => [
      name,
      publication.isDesired,
    ]),
  ) as Record<keyof Publications, boolean>;
}

describe("remote track logging", () => {
  it("logs remote participant and track events on the connection logger", () => {
    setupTest();
    const info = vi.fn();
    const warn = vi.fn();
    const testLogger = {
      getChild: (): unknown => testLogger,
      info,
      debug: vi.fn(),
      warn,
      error: vi.fn(),
    } as unknown as Logger;
    new Connection(connectionOpts(), testLogger);
    info.mockClear(); // drop the constructor log line

    const bob = mockRemoteParticipant({
      identity: "@bob:example.org:DEV111",
      sid: "PA_bob",
    });
    const pub = {
      kind: "audio",
      source: "microphone",
      trackSid: "TR_mic",
      isMuted: false,
      isEncrypted: true,
    } as unknown as RemoteTrackPublication;
    const messages = (): string[] => info.mock.calls.map((c) => c[0] as string);

    fakeLivekitRoom.emit(RoomEvent.ParticipantConnected, bob);
    fakeLivekitRoom.emit(
      RoomEvent.TrackSubscribed,
      {} as RemoteTrack,
      pub,
      bob,
    );
    fakeLivekitRoom.emit(RoomEvent.TrackMuted, pub, bob);
    fakeLivekitRoom.emit(
      RoomEvent.TrackStreamStateChanged,
      pub,
      Track.StreamState.Paused,
      bob,
    );
    expect(messages()).toEqual([
      "Participant connected: @bob:example.org:DEV111 (PA_bob)",
      "Subscribed: audio microphone TR_mic of @bob:example.org:DEV111 encrypted=true muted=false",
      "Muted: audio microphone TR_mic of @bob:example.org:DEV111 encrypted=true",
      "Stream paused: audio microphone TR_mic of @bob:example.org:DEV111 encrypted=true",
    ]);

    // Encryption status changes are logged; cryptor errors are warnings
    fakeLivekitRoom.emit(
      RoomEvent.ParticipantEncryptionStatusChanged,
      false,
      bob,
    );
    expect(messages().at(-1)).toBe(
      "Encryption status of @bob:example.org:DEV111: encrypted=false",
    );
    const cryptorError = new Error("missing key at index 3");
    fakeLivekitRoom.emit(RoomEvent.EncryptionError, cryptorError, bob);
    expect(warn).toHaveBeenCalledWith(
      "Encryption error for @bob:example.org:DEV111:",
      cryptorError,
    );

    // Local mute events are already logged by the Publisher
    fakeLivekitRoom.emit(RoomEvent.TrackMuted, pub, {
      ...fakeLocalParticipant,
      isLocal: true,
    } as unknown as LocalParticipant);
    expect(messages().filter((m) => m.startsWith("Muted"))).toHaveLength(1);

    // Listeners are removed when the scope ends
    testScope.end();
    fakeLivekitRoom.emit(RoomEvent.ParticipantDisconnected, bob);
    expect(
      messages().filter((m) => m.startsWith("Participant disconnected")),
    ).toHaveLength(0);
  });
});

describe("mediaState$", () => {
  it("reads a drop as a drop, for a reader that only arrives after it", async () => {
    vi.useFakeTimers();
    setupTest();
    const connection = setupRemoteConnection();
    await connection.start();
    await vi.runAllTimersAsync();
    expect(connection.mediaState$.value).toBe(MediaConnectionState.Connected);

    fakeLivekitRoom.state = LivekitConnectionState.Disconnected;
    fakeLivekitRoom.emit(
      RoomEvent.ConnectionStateChanged,
      LivekitConnectionState.Disconnected,
    );

    // A first reader since the connection connected: before, one arriving
    // with no other reader left started over and took this for a first connect
    const read: (MediaConnectionState | Error)[] = [];
    connection.mediaState$.subscribe((state) => read.push(state)).unsubscribe();
    expect(read).toEqual([MediaConnectionState.Disconnected]);
  });
});

describe("connectionQuality$", () => {
  it("follows the SFU's rating of the local participant, Unknown as null", async () => {
    const connection = await connected();
    expect(connection.connectionQuality$.value).toBeNull();

    rateUs(ConnectionQuality.Poor);
    expect(connection.connectionQuality$.value).toBe("poor");
    rateUs(ConnectionQuality.Lost);
    expect(connection.connectionQuality$.value).toBe("lost");
    rateUs(ConnectionQuality.Unknown);
    expect(connection.connectionQuality$.value).toBeNull();
  });

  it("ignores a remote participant's rating", async () => {
    const connection = await connected();
    rateUs(ConnectionQuality.Good);

    const bob = mockRemoteParticipant({ identity: "@bob:example.org:BOB" });
    fakeLivekitRoom.emit(
      RoomEvent.ConnectionQualityChanged,
      ConnectionQuality.Lost,
      bob,
    );
    expect(connection.connectionQuality$.value).toBe("good");
  });

  it.each([
    LivekitConnectionState.Reconnecting,
    LivekitConnectionState.SignalReconnecting,
  ])(
    "keeps livekit-client's rating through %s, until the SFU sends another",
    async (reconnecting) => {
      const connection = await connected();
      rateUs(ConnectionQuality.Poor);

      setLivekitState(reconnecting);
      setLivekitState(LivekitConnectionState.Connected);
      expect(connection.connectionQuality$.value).toBe("poor");

      rateUs(ConnectionQuality.Good);
      expect(connection.connectionQuality$.value).toBe("good");
    },
  );

  it("forgets the rating once stopped", async () => {
    const connection = await connected();
    rateUs(ConnectionQuality.Poor);

    await connection.stop();
    expect(connection.connectionQuality$.value).toBeNull();
  });

  async function connected(): Promise<Connection> {
    setupTest();
    const connection = setupRemoteConnection();
    await connection.start();
    return connection;
  }

  /** What livekit-client does with an SFU update naming our participant. */
  function rateUs(quality: ConnectionQuality): void {
    Object.assign(fakeLocalParticipant, { connectionQuality: quality });
    localParticipantEventEmiter.emit(
      ParticipantEvent.ConnectionQualityChanged,
      quality,
    );
  }

  function setLivekitState(state: LivekitConnectionState): void {
    fakeLivekitRoom.state = state;
    fakeLivekitRoom.emit(RoomEvent.ConnectionStateChanged, state);
  }
});

//
// NOT USED ANYMORE ?
//
// This setup look like sth for the Publisher. Not a connection.

// describe("PublishConnection", () => {
//   // let fakeBlurProcessor: ProcessorWrapper<BackgroundOptions>;
//   let roomFactoryMock: Mock<() => LivekitRoom>;
//   let muteStates: MockedObject<MuteStates>;

//   function setUpPublishConnection(): void {
//     setupTest();

//     roomFactoryMock = vi.fn().mockReturnValue(fakeLivekitRoom);

//     muteStates = mockMuteStates();

//     // fakeBlurProcessor = vi.mocked<ProcessorWrapper<BackgroundOptions>>({
//     //   name: "BackgroundBlur",
//     //   restart: vi.fn().mockResolvedValue(undefined),
//     //   setOptions: vi.fn().mockResolvedValue(undefined),
//     //   getOptions: vi.fn().mockReturnValue({ strength: 0.5 }),
//     //   isRunning: vi.fn().mockReturnValue(false)
//     // });
//   }

// describe("Livekit room creation", () => {
//   function createSetup(): void {
//     setUpPublishConnection();

//     const fakeTrackProcessorSubject$ = new BehaviorSubject<ProcessorState>({
//       supported: true,
//       processor: undefined,
//     });

//     const opts: ConnectionOpts = {
//       client: client,
//       transport: livekitFocus,
//       scope: testScope,
//       livekitRoomFactory: roomFactoryMock,
//     };

//     const audioInput = {
//       available$: of(new Map([["mic1", { id: "mic1" }]])),
//       selected$: new BehaviorSubject({ id: "mic1" }),
//       select(): void {},
//     };

//     const videoInput = {
//       available$: of(new Map([["cam1", { id: "cam1" }]])),
//       selected$: new BehaviorSubject({ id: "cam1" }),
//       select(): void {},
//     };

//     const audioOutput = {
//       available$: of(new Map([["speaker", { id: "speaker" }]])),
//       selected$: new BehaviorSubject({ id: "speaker" }),
//       select(): void {},
//     };

//     // TODO understand what is wrong with our mocking that requires ts-expect-error
//     const fakeDevices = mockMediaDevices({
//       // @ts-expect-error Mocking only
//       audioInput,
//       // @ts-expect-error Mocking only
//       videoInput,
//       // @ts-expect-error Mocking only
//       audioOutput,
//     });

//     new Connection(
//       opts,
//       fakeDevices,
//       muteStates,
//       undefined,
//       fakeTrackProcessorSubject$,
//     );
//   }

//   it("should create room with proper initial audio and video settings", () => {
//     createSetup();

//     expect(roomFactoryMock).toHaveBeenCalled();

//     const lastCallArgs =
//       roomFactoryMock.mock.calls[roomFactoryMock.mock.calls.length - 1];

//     const roomOptions = lastCallArgs.pop() as unknown as RoomOptions;
//     expect(roomOptions).toBeDefined();

//     expect(roomOptions!.videoCaptureDefaults?.deviceId).toEqual("cam1");
//     expect(roomOptions!.audioCaptureDefaults?.deviceId).toEqual("mic1");
//     expect(roomOptions!.audioOutput?.deviceId).toEqual("speaker");
//   });

//   it("respect controlledAudioDevices", () => {
//     // TODO: Refactor the code to make it testable.
//     // The UrlParams module is a singleton has a cache and is very hard to test.
//     // This breaks other tests as well if not handled properly.
//     // vi.mock(import("./../UrlParams"), () => {
//     //   return {
//     //     getUrlParams: vi.fn().mockReturnValue({
//     //       controlledAudioDevices: true
//     //     })
//     //   };
//     // });
//   });
// });
// });
