/*
Copyright 2025 Element Creations Ltd.
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  connectedParticipantsObserver,
  connectionStateObserver,
} from "@livekit/components-core";
import {
  ConnectionError,
  ConnectionErrorReason,
  type ConnectionState as LivekitConnectionState,
  DisconnectReason,
  getBrowser,
  type Participant,
  type RemoteParticipant,
  type RemoteTrackPublication,
  type Room as LivekitRoom,
  RoomEvent,
  type SubscriptionError,
  type Track,
  type TrackPublication,
} from "livekit-client";
import { type Logger } from "matrix-js-sdk/lib/logger";
import { BehaviorSubject } from "rxjs";

import {
  DuplicateIdentityError,
  MatrixRTCError,
  InsufficientCapacityError,
  LivekitConnectionError,
  PeerConnectionTimeoutError,
  SFURoomCreationRestrictedError,
  UnknownRTCError,
} from "../../errors";
import { type Behavior } from "../../reactive/Behavior";
import { type ObservableScope } from "../../reactive/ObservableScope";
import { type ConnectionRole, type ResolvedKey, type SFUConfig } from "./auth";
import { resolvedKey } from "./auth/types";
import { type ConnectionSlots } from "./ConnectionSlots";

/**
 * How long a stopped connection keeps its slot while disconnecting. A
 * disconnect that stalls would otherwise hold back its replacement for good.
 */
export const DISCONNECT_TIMEOUT_MS = 5000;

export interface ConnectionOpts {
  /** Whether we publish on this connection or only subscribe. */
  role: ConnectionRole;
  /** Where to connect and with which token. */
  config: SFUConfig;
  /** The gate every connect passes, shared by all connections of the call. */
  slots: ConnectionSlots;
  /** The observable scope to use for this connection. */
  scope: ObservableScope;

  /** Optional factory to create the LiveKit room, mainly for testing purposes. */
  livekitRoomFactory: () => LivekitRoom;
}

export type ConnectionState =
  /** Created, nothing started yet. */
  | { state: "initialized" }
  /** `start` was called; another connection to the same SFU room under the same identity is still closing. */
  | { state: "waitingForSlot" }
  /** The connect is under way or done; the LiveKit room's own state from here. */
  | { state: "authenticated"; livekitState: LivekitConnectionState }
  | { state: "error"; error: MatrixRTCError }
  | { state: "stopped" };

/**
 * A connection to a Matrix RTC LiveKit backend.
 *
 * Expose observables for participants and connection state.
 */
export class Connection {
  // Private Behavior
  private readonly _state$ = new BehaviorSubject<ConnectionState>({
    state: "initialized",
  });

  /**
   * The current state of the connection to the media transport.
   */
  public readonly state$: Behavior<ConnectionState> = this._state$;

  /** Whether we publish on this connection or only subscribe. */
  public readonly role: ConnectionRole;

  /** The SFU, the token, and the room and identity the token carries. */
  public readonly config: SFUConfig;

  /** The SFU room and identity this connection occupies. */
  public readonly key: ResolvedKey;

  public readonly livekitRoom: LivekitRoom;

  private scope: ObservableScope;

  /**
   * The remote LiveKit participants that are visible on this connection.
   *
   * Note that this may include participants that are connected only to
   * subscribe, or publishers that are otherwise unattested in MatrixRTC state.
   * It is therefore more low-level than what should be presented to the user.
   */
  public readonly remoteParticipants$: Behavior<RemoteParticipant[]>;

  /**
   * Whether the connection has been stopped.
   * @see Connection.stop
   * */
  protected stopped = false;
  private started = false;
  /**
   * Set while a connection we replaced may still be in the SFU room: it gave
   * up the slot before it had disconnected. Settles once it has.
   */
  private predecessorClosing: Promise<void> | null = null;

  private readonly slots: ConnectionSlots;
  private readonly logger: Logger;
  /**
   * Creates a new connection to a matrix RTC LiveKit backend.
   *
   * @param opts - Connection options {@link ConnectionOpts}.
   *
   * @param logger - The logger to use.
   */
  public constructor(opts: ConnectionOpts, logger: Logger) {
    const { role, config, slots, scope } = opts;
    this.logger = logger.getChild(
      `[Connection ${config.url} ${config.livekitAlias}]`,
    );
    this.logger.debug(`constructor called`);

    this.scope = scope;
    this.livekitRoom = opts.livekitRoomFactory();
    this.role = role;
    this.config = config;
    this.key = resolvedKey(config);
    this.slots = slots;

    this.remoteParticipants$ = scope.behavior(
      // Only tracks remote participants
      connectedParticipantsObserver(this.livekitRoom),
    );
    this.logRemoteTrackEvents();
    this.failOnEviction();

    scope.onEnd(() => {
      this.logger.info(`Connection scope ended, stopping connection`);
      void this.stop();
    });
  }

  /**
   * Turns the SFU closing this connection because another one joined under
   * its identity into an error, and has the slots remember it. Nothing
   * reconnects from an error; connecting again would evict the other
   * connection in turn.
   *
   * The exception is a connection that replaced one still disconnecting: the
   * other session is then most likely that one joining again, so this one
   * connects again, once, when it has closed.
   */
  private failOnEviction(): void {
    const onDisconnected = (reason?: DisconnectReason): void => {
      if (this.stopped || reason !== DisconnectReason.DUPLICATE_IDENTITY)
        return;
      const predecessorClosing = this.predecessorClosing;
      if (predecessorClosing !== null) {
        this.predecessorClosing = null;
        this.logger.warn(
          "The SFU closed this connection while the one it replaced was still disconnecting; connecting again once that has closed",
        );
        // The state carries the progress, errors included
        this.connectAfter(async () => predecessorClosing).catch(() => {});
        return;
      }
      this.logger.warn(
        "The SFU closed this connection: another one joined under its identity",
      );
      this.slots.evict(this.key);
      this.setState({ state: "error", error: new DuplicateIdentityError() });
    };
    this.livekitRoom.on(RoomEvent.Disconnected, onDisconnected);
    this.scope.onEnd(() => {
      this.livekitRoom.off(RoomEvent.Disconnected, onDisconnected);
    });
  }

  private setState(state: ConnectionState): void {
    // The room goes on reporting its own state after a failure; the first
    // error stays until the connection is stopped
    if (this._state$.value.state === "error" && state.state !== "stopped")
      return;
    this._state$.next(state);
  }

  /**
   * Logs the lifecycle of remote participants and their tracks as seen by
   * livekit-client, so that rageshakes show what a tile should have been
   * rendering (published, subscribed, muted, paused) for each remote member.
   */
  private logRemoteTrackEvents(): void {
    const room = this.livekitRoom;
    const log = this.logger.getChild("[RemoteTracks]");
    // The encryption flag matters: if the publisher encrypts but this client
    // believes the track is unencrypted, the cryptor is bypassed and raw
    // ciphertext reaches the decoder (audible as loud noise bursts).
    const track = (pub: TrackPublication, p: Participant): string =>
      `${pub.kind} ${pub.source} ${pub.trackSid} of ${p.identity} encrypted=${pub.isEncrypted}`;

    const onParticipantConnected = (p: RemoteParticipant): void =>
      log.info(`Participant connected: ${p.identity} (${p.sid})`);
    const onParticipantDisconnected = (p: RemoteParticipant): void =>
      log.info(`Participant disconnected: ${p.identity} (${p.sid})`);
    const onTrackPublished = (
      pub: RemoteTrackPublication,
      p: RemoteParticipant,
    ): void => log.info(`Published: ${track(pub, p)} muted=${pub.isMuted}`);
    const onTrackUnpublished = (
      pub: RemoteTrackPublication,
      p: RemoteParticipant,
    ): void => log.info(`Unpublished: ${track(pub, p)}`);
    const onTrackSubscribed = (
      _t: Track,
      pub: RemoteTrackPublication,
      p: RemoteParticipant,
    ): void => log.info(`Subscribed: ${track(pub, p)} muted=${pub.isMuted}`);
    const onTrackUnsubscribed = (
      _t: Track,
      pub: RemoteTrackPublication,
      p: RemoteParticipant,
    ): void => log.info(`Unsubscribed: ${track(pub, p)}`);
    const onTrackSubscriptionFailed = (
      trackSid: string,
      p: RemoteParticipant,
      reason?: SubscriptionError,
    ): void =>
      log.warn(
        `Subscription failed: ${trackSid} of ${p.identity} reason=${reason}`,
      );
    // Mute events also fire for the local participant, which the Publisher
    // already logs.
    const onTrackMuted = (pub: TrackPublication, p: Participant): void => {
      if (!p.isLocal) log.info(`Muted: ${track(pub, p)}`);
    };
    const onTrackUnmuted = (pub: TrackPublication, p: Participant): void => {
      if (!p.isLocal) log.info(`Unmuted: ${track(pub, p)}`);
    };
    const onTrackStreamStateChanged = (
      pub: RemoteTrackPublication,
      state: Track.StreamState,
      p: RemoteParticipant,
    ): void => log.info(`Stream ${state}: ${track(pub, p)}`);
    const onEncryptionStatusChanged = (
      encrypted: boolean,
      p?: Participant,
    ): void =>
      log.info(
        `Encryption status of ${p?.identity ?? "unknown participant"}: encrypted=${encrypted}`,
      );
    // livekit-client throttles these per cryptor; they indicate frames being
    // dropped (missing/invalid key).
    const onEncryptionError = (error: Error, p?: Participant): void =>
      log.warn(
        `Encryption error for ${p?.identity ?? "unknown participant"}:`,
        error,
      );

    room
      .on(RoomEvent.ParticipantConnected, onParticipantConnected)
      .on(RoomEvent.ParticipantDisconnected, onParticipantDisconnected)
      .on(RoomEvent.TrackPublished, onTrackPublished)
      .on(RoomEvent.TrackUnpublished, onTrackUnpublished)
      .on(RoomEvent.TrackSubscribed, onTrackSubscribed)
      .on(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed)
      .on(RoomEvent.TrackSubscriptionFailed, onTrackSubscriptionFailed)
      .on(RoomEvent.TrackMuted, onTrackMuted)
      .on(RoomEvent.TrackUnmuted, onTrackUnmuted)
      .on(RoomEvent.TrackStreamStateChanged, onTrackStreamStateChanged)
      .on(
        RoomEvent.ParticipantEncryptionStatusChanged,
        onEncryptionStatusChanged,
      )
      .on(RoomEvent.EncryptionError, onEncryptionError);
    this.scope.onEnd(() => {
      room
        .off(RoomEvent.ParticipantConnected, onParticipantConnected)
        .off(RoomEvent.ParticipantDisconnected, onParticipantDisconnected)
        .off(RoomEvent.TrackPublished, onTrackPublished)
        .off(RoomEvent.TrackUnpublished, onTrackUnpublished)
        .off(RoomEvent.TrackSubscribed, onTrackSubscribed)
        .off(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed)
        .off(RoomEvent.TrackSubscriptionFailed, onTrackSubscriptionFailed)
        .off(RoomEvent.TrackMuted, onTrackMuted)
        .off(RoomEvent.TrackUnmuted, onTrackUnmuted)
        .off(RoomEvent.TrackStreamStateChanged, onTrackStreamStateChanged)
        .off(
          RoomEvent.ParticipantEncryptionStatusChanged,
          onEncryptionStatusChanged,
        )
        .off(RoomEvent.EncryptionError, onEncryptionError);
    });
  }

  /**
   * Starts the connection, once.
   *
   * This will:
   * 1. Wait until no other connection occupies the SFU room and identity the
   *    token leads to.
   * 2. Connect to the LiveKit room the token is for.
   *
   * The errors are also represented as a state in the `state$` observable.
   * It is safe to ignore those errors and handle them accordingly via the `state$` observable.
   * @throws {DuplicateIdentityError} if the SFU evicted a connection to this room under this identity earlier in the call.
   * @throws {InsufficientCapacityError} if the LiveKit server indicates that it has insufficient capacity to accept the connection.
   * @throws {SFURoomCreationRestrictedError} if the LiveKit server indicates that the room does not exist and cannot be created.
   */
  // TODO consider an autostart pattern...
  public async start(): Promise<void> {
    // A second claim would queue behind our own
    if (this.stopped || this.started) return;
    this.started = true;
    this.logger.debug("Starting Connection");
    await this.connectAfter(async () => {
      await this.slots.acquire(this.key, this);
      if (this.stopped) return;
      this.predecessorClosing = this.slots.closing(this.key);
      connectionStateObserver(this.livekitRoom)
        .pipe(this.scope.bind())
        .subscribe((livekitState) =>
          this.setState({ state: "authenticated", livekitState }),
        );
    });
  }

  /** Connects the LiveKit room once `ready` has resolved, unless stopped by then. */
  private async connectAfter(ready: () => Promise<void>): Promise<void> {
    const { url, jwt } = this.config;
    try {
      this.setState({ state: "waitingForSlot" });
      await ready();
      // If we were stopped while waiting, don't proceed to connect
      if (this.stopped) return;

      try {
        this.logger.info(`livekitRoom.connect ${url}`);
        await this.connectLivekitRoom(url, jwt);
        this.logger.info(`livekitRoom.connect SUCCESS ${url}`);
      } catch (e) {
        this.logger.info(`livekitRoom.connect FAILED ${url}`, e);
        // LiveKit uses 503 to indicate that the server has hit its track limits.
        // https://github.com/livekit/livekit/blob/fcb05e97c5a31812ecf0ca6f7efa57c485cea9fb/pkg/service/rtcservice.go#L171
        // It also errors with a status code of 200 (yes, really) for room
        // participant limits.
        // LiveKit Cloud uses 429 for connection limits.
        // Either way, all these errors can be explained as "insufficient capacity".
        if (e instanceof ConnectionError) {
          if (e.status === 503 || e.status === 200 || e.status === 429) {
            throw new InsufficientCapacityError();
          }
          if (e.status === 404) {
            // error msg is "Failed to create call"
            // error description is "Call creation might be restricted to authorized users only. Try again later, or contact your server admin if the problem persists."
            // The room does not exist. There are two different modes of operation for the SFU:
            // - the room is created on the fly when connecting (livekit `auto_create` option)
            // - Only authorized users can create rooms, so the room must exist before connecting (done by the auth jwt service)
            // In the first case there will not be a 404, so we are in the second case.
            throw new SFURoomCreationRestrictedError();
          }

          if (e.reason === ConnectionErrorReason.Timeout) {
            // Unabled to establish peer connection within the timeout
            throw new PeerConnectionTimeoutError();
          }

          throw new LivekitConnectionError(e);
        }
        throw e;
      }
      // If we were stopped while connecting, don't proceed to update state.
      if (this.stopped) return;
    } catch (error) {
      if (this.stopped) {
        // stop() was called while we were connecting, which makes the pending
        // connect reject. That is the abort we asked for, not a failure, so
        // don't record an error state on a stopped connection or rethrow it
        // (start() is not necessarily awaited by the caller, so a throw here
        // becomes an unhandled promise rejection).
        this.logger.debug(`Connect aborted because the connection was stopped`);
        return;
      }
      this.logger.debug(`Failed to connect to LiveKit room: ${error}`);
      this.setState({
        state: "error",
        error:
          error instanceof MatrixRTCError
            ? error
            : error instanceof Error
              ? new UnknownRTCError(error)
              : new UnknownRTCError(new Error(`${error}`)),
      });
      // Its okay to ignore the throw. The error is part of the state.
      throw error;
    }
  }

  // The only caller of `livekitRoom.connect`, and only reached from `start`
  // once the slot is ours
  private async connectLivekitRoom(url: string, jwt: string): Promise<void> {
    try {
      await this.livekitRoom.connect(url, jwt);
    } catch (e) {
      // Behind a proxy, Firefox fails the first WebSocket to a host after trying
      // it over HTTP/2, so a join that fails on the WebSocket gets a second try.
      // https://bugzilla.mozilla.org/show_bug.cgi?id=2015411
      const failedOnFirefoxWebSocket =
        getBrowser()?.name === "Firefox" &&
        e instanceof ConnectionError &&
        e.reason === ConnectionErrorReason.WebSocket;
      if (this.stopped || !failedOnFirefoxWebSocket) throw e;
      this.logger.info(`livekitRoom.connect RETRY ${url}`, e);
      await this.livekitRoom.connect(url, jwt);
    }
  }

  /**
   * Stops the connection.
   *
   * This will disconnect from the LiveKit room and only then give up the
   * slot, so that a connection replacing this one never overlaps with it,
   * unless the disconnect takes longer than {@link DISCONNECT_TIMEOUT_MS}:
   * the slots are then told that this one is still closing.
   * If the connection is already stopped, this is a no-op.
   */
  public async stop(): Promise<void> {
    this.logger.debug("stop: disconnecting from lk room");
    if (this.stopped) return;
    // Mark as stopped before disconnecting so that a connect() aborted by the
    // disconnect sees the flag and does not report the abort as an error.
    this.stopped = true;
    const disconnecting = this.livekitRoom.disconnect();
    let stalled = false;
    try {
      stalled = await this.stalls(disconnecting);
    } finally {
      this.slots.release(this.key, this, stalled ? disconnecting : undefined);
    }
    this.setState({ state: "stopped" });
    this.logger.debug("stop: DONE disconnecting from lk room");
  }

  /** Whether the disconnect is still pending after {@link DISCONNECT_TIMEOUT_MS}. */
  private async stalls(disconnecting: Promise<void>): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => {
        this.logger.warn(
          `stop: still disconnecting after ${DISCONNECT_TIMEOUT_MS} ms, giving up the slot`,
        );
        resolve(true);
      }, DISCONNECT_TIMEOUT_MS);
    });
    try {
      return await Promise.race([disconnecting.then(() => false), timedOut]);
    } finally {
      clearTimeout(timer);
    }
  }
}
