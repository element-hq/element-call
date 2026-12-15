/*
Copyright 2025 Element Creations Ltd.
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import EventEmitter from "events";
import {
  ConnectionError,
  DisconnectReason,
  type LocalParticipant,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
  type Room as LivekitRoom,
  RoomEvent,
  Track,
  ConnectionState as LivekitConnectionState,
} from "livekit-client";
import { logger, type Logger } from "matrix-js-sdk/lib/logger";
import {
  afterEach,
  describe,
  expect,
  it,
  type MockedObject,
  onTestFinished,
  vi,
} from "vitest";

import { DuplicateIdentityError, LivekitConnectionError } from "../../errors";
import { ObservableScope } from "../../reactive/ObservableScope";
import { flushPromises } from "../../utils/test";
import {
  Connection,
  DISCONNECT_TIMEOUT_MS,
  type ConnectionState,
  type ConnectionOpts,
} from "./Connection.ts";
import { ConnectionSlots } from "./ConnectionSlots";
import {
  fakeLivekitRoom as createFakeLivekitRoom,
  mockRemoteParticipant,
  setLivekitState,
  sfuConfig,
} from "./test";

let testScope: ObservableScope;

let slots: ConnectionSlots;

let fakeLivekitRoom: MockedObject<LivekitRoom>;

let localParticipantEventEmiter: EventEmitter;
let fakeLocalParticipant: MockedObject<LocalParticipant>;

const FIREFOX_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:147.0) Gecko/20100101 Firefox/147.0";
const CHROME_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

const url = "wss://matrix-rtc.m.localhost/livekit/sfu";
const config = sfuConfig(url);

/** The options of a subscriber connection made with `config`. */
function connectionOpts(): ConnectionOpts {
  return {
    role: "subscriber",
    config,
    slots,
    scope: testScope,
    livekitRoomFactory: () => fakeLivekitRoom,
  };
}

function setupTest(): void {
  testScope = new ObservableScope();
  slots = new ConnectionSlots();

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

  fakeLivekitRoom = createFakeLivekitRoom(fakeLocalParticipant);
}

function setupRemoteConnection(): Connection {
  const opts = connectionOpts();

  fakeLivekitRoom.connect.mockImplementation(async (): Promise<void> => {
    setLivekitState(fakeLivekitRoom, LivekitConnectionState.Connecting);
    setLivekitState(fakeLivekitRoom, LivekitConnectionState.Connected);
    return Promise.resolve();
  });

  return new Connection(opts, logger);
}

/** What livekit-client does when the SFU closes the connection. */
function disconnectedByServer(reason: DisconnectReason): void {
  setLivekitState(fakeLivekitRoom, LivekitConnectionState.Disconnected);
  fakeLivekitRoom.emit(RoomEvent.Disconnected, reason);
}

function captureStates(connection: Connection): ConnectionState[] {
  const capturedStates: ConnectionState[] = [];
  const s = connection.state$.subscribe((value) => {
    capturedStates.push(value);
  });
  onTestFinished(() => s.unsubscribe());
  return capturedStates;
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
});

describe("Start connection states", () => {
  it("start in initialized state", () => {
    setupTest();

    const opts = connectionOpts();
    const connection = new Connection(opts, logger);

    expect(connection.state$.getValue()).toEqual({ state: "initialized" });
  });

  it("fail to connect to livekit error state", async () => {
    setupTest();
    vi.useFakeTimers();

    const opts = connectionOpts();

    const connection = new Connection(opts, logger);

    const capturedStates = captureStates(connection);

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

    expect(capturedState).toEqual({ state: "waitingForSlot" });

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

    const capturedStates = captureStates(connection);

    await connection.start();
    await vi.runAllTimersAsync();

    expect(capturedStates).toEqual([
      { state: "initialized" },
      { state: "waitingForSlot" },
      {
        state: "authenticated",
        livekitState: LivekitConnectionState.Disconnected,
      },
      {
        state: "authenticated",
        livekitState: LivekitConnectionState.Connecting,
      },
      {
        state: "authenticated",
        livekitState: LivekitConnectionState.Connected,
      },
    ]);
  });

  it("connects to the SFU with the token it was created with", async () => {
    setupTest();
    const connection = new Connection(connectionOpts(), logger);

    await connection.start();

    expect(fakeLivekitRoom.connect).toHaveBeenCalledExactlyOnceWith(
      url,
      config.jwt,
    );
    expect(connection.config).toBe(config);
  });

  it("retries a join that failed on the WebSocket in Firefox", async () => {
    setupTest();
    mockUserAgent(FIREFOX_USER_AGENT);
    const connection = setupRemoteConnection();
    const capturedStates = captureStates(connection);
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

    const capturedStates = captureStates(connection);

    // livekit-client rejects a pending connect() when disconnect() is called.
    const pendingConnect = Promise.withResolvers<void>();
    fakeLivekitRoom.connect.mockReturnValue(pendingConnect.promise);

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

describe("the slot for an SFU room and identity", () => {
  /** A second connection made with a token to the same SFU room and identity. */
  function setupDuplicate(): {
    duplicate: Connection;
    room: MockedObject<LivekitRoom>;
  } {
    const room = createFakeLivekitRoom();
    const duplicate = new Connection(
      {
        ...connectionOpts(),
        // Another token: what counts is where it leads
        config: { ...config, jwt: "another token" },
        livekitRoomFactory: () => room,
      },
      logger,
    );
    return { duplicate, room };
  }

  it("does not connect while another connection to it is connecting or connected", async () => {
    setupTest();
    const pendingConnect = Promise.withResolvers<void>();
    fakeLivekitRoom.connect.mockReturnValue(pendingConnect.promise);
    const first = new Connection(connectionOpts(), logger);
    const { duplicate, room } = setupDuplicate();

    void first.start();
    void duplicate.start();
    await flushPromises();
    expect(fakeLivekitRoom.connect).toHaveBeenCalledOnce();
    expect(room.connect).not.toHaveBeenCalled();
    expect(duplicate.state$.value).toEqual({ state: "waitingForSlot" });

    pendingConnect.resolve();
    await flushPromises();
    expect(room.connect).not.toHaveBeenCalled();
  });

  it("connects only once the connection before it has finished disconnecting", async () => {
    setupTest();
    const disconnecting = Promise.withResolvers<void>();
    fakeLivekitRoom.disconnect.mockReturnValue(disconnecting.promise);
    const first = new Connection(connectionOpts(), logger);
    const { duplicate, room } = setupDuplicate();
    await first.start();
    void duplicate.start();

    const stopping = first.stop();
    await flushPromises();
    expect(room.connect).not.toHaveBeenCalled();

    disconnecting.resolve();
    await stopping;
    await flushPromises();
    expect(room.connect).toHaveBeenCalledExactlyOnceWith(url, "another token");
  });

  it("connects once the connection before it has been disconnecting for too long", async () => {
    setupTest();
    vi.useFakeTimers();
    fakeLivekitRoom.disconnect.mockReturnValue(new Promise<void>(() => {}));
    const first = new Connection(connectionOpts(), logger);
    const { duplicate, room } = setupDuplicate();
    await first.start();
    void duplicate.start();

    const stopping = first.stop();
    await vi.advanceTimersByTimeAsync(DISCONNECT_TIMEOUT_MS - 1);
    expect(room.connect).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await stopping;
    expect(first.state$.value).toEqual({ state: "stopped" });
    expect(room.connect).toHaveBeenCalledExactlyOnceWith(url, "another token");
  });

  describe("taken over from a connection that was still disconnecting", () => {
    /** The duplicate, connected in place of a first connection whose disconnect has not finished. */
    async function replacedWhileDisconnecting(): Promise<{
      duplicate: Connection;
      room: MockedObject<LivekitRoom>;
      disconnecting: PromiseWithResolvers<void>;
    }> {
      setupTest();
      vi.useFakeTimers();
      const disconnecting = Promise.withResolvers<void>();
      fakeLivekitRoom.disconnect.mockReturnValue(disconnecting.promise);
      const first = new Connection(connectionOpts(), logger);
      const { duplicate, room } = setupDuplicate();
      await first.start();
      void duplicate.start();
      void first.stop();
      await vi.advanceTimersByTimeAsync(DISCONNECT_TIMEOUT_MS);
      expect(room.connect).toHaveBeenCalledOnce();
      return { duplicate, room, disconnecting };
    }

    const evict = (room: MockedObject<LivekitRoom>): void => {
      setLivekitState(room, LivekitConnectionState.Disconnected);
      room.emit(RoomEvent.Disconnected, DisconnectReason.DUPLICATE_IDENTITY);
    };

    it("connects again once that connection has closed, where the SFU closed it for a duplicate identity meanwhile", async () => {
      const { duplicate, room, disconnecting } =
        await replacedWhileDisconnecting();

      evict(room);
      await vi.advanceTimersByTimeAsync(0);

      expect(duplicate.state$.value).toEqual({ state: "waitingForSlot" });
      expect(room.connect).toHaveBeenCalledOnce();

      disconnecting.resolve();
      await vi.advanceTimersByTimeAsync(0);

      expect(room.connect).toHaveBeenCalledTimes(2);
      expect(room.connect).toHaveBeenLastCalledWith(url, "another token");
      // The key was not ruled out for the rest of the call
      const later = createFakeLivekitRoom();
      await duplicate.stop();
      await new Connection(
        { ...connectionOpts(), livekitRoomFactory: () => later },
        logger,
      ).start();
      expect(later.connect).toHaveBeenCalledOnce();
    });

    it("connects again where that connection had closed by the time the SFU's close was seen", async () => {
      const { room, disconnecting } = await replacedWhileDisconnecting();
      disconnecting.resolve();
      await vi.advanceTimersByTimeAsync(0);

      evict(room);
      await vi.advanceTimersByTimeAsync(0);

      expect(room.connect).toHaveBeenCalledTimes(2);
    });

    it("fails for good where the SFU closes it a second time", async () => {
      const { duplicate, room, disconnecting } =
        await replacedWhileDisconnecting();
      evict(room);
      disconnecting.resolve();
      await vi.advanceTimersByTimeAsync(0);

      evict(room);
      await vi.advanceTimersByTimeAsync(0);

      expect(duplicate.state$.value).toEqual({
        state: "error",
        error: expect.any(DuplicateIdentityError),
      });
      expect(room.connect).toHaveBeenCalledTimes(2);
    });

    it("does not connect again where it is stopped while waiting for that connection to close", async () => {
      const { duplicate, room, disconnecting } =
        await replacedWhileDisconnecting();
      evict(room);

      await duplicate.stop();
      disconnecting.resolve();
      await vi.advanceTimersByTimeAsync(0);

      expect(room.connect).toHaveBeenCalledOnce();
      expect(duplicate.state$.value).toEqual({ state: "stopped" });
    });
  });

  it("gives the slot up even where disconnecting fails", async () => {
    setupTest();
    fakeLivekitRoom.disconnect.mockRejectedValue(new Error("already gone"));
    const first = new Connection(connectionOpts(), logger);
    const { duplicate, room } = setupDuplicate();
    await first.start();
    void duplicate.start();

    await expect(first.stop()).rejects.toThrow("already gone");
    await flushPromises();
    expect(room.connect).toHaveBeenCalledOnce();
  });

  it("never connects where it is stopped while waiting", async () => {
    setupTest();
    const first = new Connection(connectionOpts(), logger);
    const { duplicate, room } = setupDuplicate();
    await first.start();
    const started = duplicate.start();

    await duplicate.stop();
    await first.stop();

    await expect(started).resolves.toBeUndefined();
    expect(room.connect).not.toHaveBeenCalled();
    expect(duplicate.state$.value).toEqual({ state: "stopped" });
  });

  it("does not wait for a connection to another room, identity or SFU", async () => {
    setupTest();
    const first = new Connection(connectionOpts(), logger);
    await first.start();

    for (const other of [
      sfuConfig(url, "another room"),
      sfuConfig(url, "room", "another identity"),
      sfuConfig("wss://sfu.sample.com"),
    ]) {
      const room = createFakeLivekitRoom();
      const connection = new Connection(
        { ...connectionOpts(), config: other, livekitRoomFactory: () => room },
        logger,
      );
      await connection.start();
      expect(room.connect).toHaveBeenCalledOnce();
    }
  });

  it("does not start once stopped", async () => {
    setupTest();
    const connection = new Connection(connectionOpts(), logger);
    await connection.stop();

    await connection.start();

    expect(fakeLivekitRoom.connect).not.toHaveBeenCalled();
    // The slot was never claimed, so another connection is not held back
    const { duplicate, room } = setupDuplicate();
    await duplicate.start();
    expect(room.connect).toHaveBeenCalledOnce();
  });
});

describe("eviction by the SFU", () => {
  it("fails with a duplicate identity error and stays failed", async () => {
    setupTest();
    const connection = setupRemoteConnection();
    await connection.start();

    disconnectedByServer(DisconnectReason.DUPLICATE_IDENTITY);

    const failed = connection.state$.value;
    expect(failed).toEqual({
      state: "error",
      error: expect.any(DuplicateIdentityError),
    });

    // The room goes on reporting its state
    setLivekitState(fakeLivekitRoom, LivekitConnectionState.Disconnected);
    setLivekitState(fakeLivekitRoom, LivekitConnectionState.Reconnecting);
    expect(connection.state$.value).toBe(failed);
  });

  it("does not connect again", async () => {
    setupTest();
    const connection = setupRemoteConnection();
    await connection.start();
    disconnectedByServer(DisconnectReason.DUPLICATE_IDENTITY);

    await connection.start().catch(() => {});
    await flushPromises();

    expect(fakeLivekitRoom.connect).toHaveBeenCalledOnce();
  });

  it("keeps a later connection to the same SFU room and identity from connecting, while it is held and after", async () => {
    setupTest();
    const evicted = setupRemoteConnection();
    await evicted.start();
    disconnectedByServer(DisconnectReason.DUPLICATE_IDENTITY);

    const rooms = [createFakeLivekitRoom(), createFakeLivekitRoom()];
    const [whileHeld, after] = rooms.map(
      (room) =>
        new Connection(
          { ...connectionOpts(), livekitRoomFactory: () => room },
          logger,
        ),
    );

    const started = whileHeld.start();
    await evicted.stop();
    await expect(started).rejects.toThrow(DuplicateIdentityError);
    await expect(after.start()).rejects.toThrow(DuplicateIdentityError);

    for (const room of rooms) expect(room.connect).not.toHaveBeenCalled();
    for (const connection of [whileHeld, after])
      expect(connection.state$.value).toEqual({
        state: "error",
        error: expect.any(DuplicateIdentityError),
      });
  });

  it("still connects to another room on the same SFU", async () => {
    setupTest();
    const evicted = setupRemoteConnection();
    await evicted.start();
    disconnectedByServer(DisconnectReason.DUPLICATE_IDENTITY);

    const room = createFakeLivekitRoom();
    const other = new Connection(
      {
        ...connectionOpts(),
        config: sfuConfig(url, "another room"),
        livekitRoomFactory: () => room,
      },
      logger,
    );
    await other.start();

    expect(room.connect).toHaveBeenCalledOnce();
  });

  it.each([
    ["the server shutting down", DisconnectReason.SERVER_SHUTDOWN],
    ["being removed from the room", DisconnectReason.PARTICIPANT_REMOVED],
    ["no reason", undefined],
  ])(
    "does not take a disconnect for %s as an eviction",
    async (_what, reason) => {
      setupTest();
      const connection = setupRemoteConnection();
      await connection.start();

      setLivekitState(fakeLivekitRoom, LivekitConnectionState.Disconnected);
      fakeLivekitRoom.emit(RoomEvent.Disconnected, reason);

      expect(connection.state$.value).toEqual({
        state: "authenticated",
        livekitState: LivekitConnectionState.Disconnected,
      });
      // Nothing was remembered either
      await connection.stop();
      const room = createFakeLivekitRoom();
      await new Connection(
        { ...connectionOpts(), livekitRoomFactory: () => room },
        logger,
      ).start();
      expect(room.connect).toHaveBeenCalledOnce();
    },
  );

  it("is not an error once we stopped the connection ourselves", async () => {
    setupTest();
    const connection = setupRemoteConnection();
    await connection.start();
    const disconnecting = Promise.withResolvers<void>();
    fakeLivekitRoom.disconnect.mockReturnValue(disconnecting.promise);

    const stopping = connection.stop();
    disconnectedByServer(DisconnectReason.DUPLICATE_IDENTITY);
    disconnecting.resolve();
    await stopping;

    expect(connection.state$.value).toEqual({ state: "stopped" });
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
