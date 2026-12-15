/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * The public types of the SDK: the slot, the participation, their members and
 * transports. What a member sends is in `media-api.ts`. `createRTCSlot` in
 * `RTCSlot.ts` is the only way to obtain an implementation of them.
 */

import {
  type RTCCallIntent,
  type RTCNotificationType,
  type SlotDescription,
  type Transport,
} from "matrix-js-sdk/lib/matrixrtc";
import { type Observable } from "rxjs";

import {
  type MatrixRTCMode,
  type MediaQuality,
  type SessionTimings,
} from "./config";
import { type EncryptionSystem } from "./encryption";
import { type MatrixRTCError } from "./errors";
import {
  type LocalAudioMediaTrack,
  type LocalMedia,
  type LocalMemberMedia,
  type LocalVideoMediaTrack,
  type MediaSource,
  type MemberMedia,
  type PublishRequest,
} from "./media-api";
import {
  type MediaBackendFactory,
  type MediaConnectionState,
} from "./media-backend/api";
import { type Behavior } from "./reactive/Behavior";

export { MatrixRTCError } from "./errors";

// ---------------------------------------------------------------------------
// Slot

export interface RTCSlotOptions {
  encryptionSystem: EncryptionSystem;
  /** Which slot of the room to join. Defaults to the room's call, `m.call#ROOM`. */
  slotDescription?: SlotDescription;
}

/**
 * The namespace in a room that memberships join into. It exists while the
 * room does, with nobody in it too. The room has to be the one the client's
 * sync loop maintains (`client.getRoom(roomId)`, once the join has synced):
 * the detached copy `joinRoom` returns for a room joined just now never
 * receives the state the members are read from.
 */
export interface RTCSlot {
  readonly roomId: string;
  readonly application: string;
  readonly id: string;
  /** From the slot state event; undefined while the room has none. */
  status$: Behavior<"open" | "closed" | undefined>;
  /**
   * Everyone in the slot, one object per membership, kept for as long as the
   * membership is. Our own membership is in here too, with `local: true`,
   * once the room has seen it. No media: that is the participation's.
   */
  members$: Behavior<RTCMember[]>;
  /** The participation we are in, null between `leave()` and the next `join()`. */
  participation$: Behavior<RTCParticipation | null>;
  /**
   * Joins the slot and returns the participation that lasts until its
   * `leave()`. Throws while `participation$` is not null: a slot has one local
   * member.
   */
  join(options: RTCParticipationOptions): RTCParticipation; // Maybe MediaSession,
}

/**
 * The slot as its participation sees it: members, status and identity, without
 * `join` and `participation$`, which belong to whoever joins.
 */
export type ParticipationSlot = Omit<RTCSlot, "join" | "participation$">;

// ---------------------------------------------------------------------------
// Participation

export interface RTCParticipationOptions {
  /**
   * What the local member publishes at the join: requests the SDK captures
   * itself, or the media a lobby captured ahead of the join, which the
   * participation takes over (its tracks leave `media.tracks$`) and publishes
   * in place of capturing. `publish` on the participation adds to either from
   * then on. Kept as an option, rather than only the method, because the
   * LiveKit backend reads it to build the room's default capture options
   * before the first connection exists.
   */
  publish: PublishRequest[] | LocalMedia;
  /**
   * How our membership and keys are written: the member id and whether the
   * membership is a sticky event. Resolved by the host. Others' memberships
   * are read whatever their mode.
   */
  matrixRTCMode: MatrixRTCMode;
  /**
   * LEGACY
   *
   * Conside already removing it. just skips code in js-sdk. But rust sdk will not have this feature.
   * MSC4075 notification sent with the join. A parameter of the MatrixRTC
   * join itself, so it is here even though it is named after calls; reacting
   * to a notification (ringing, timeouts, declines) is the application's job.
   */
  sendNotificationType?: RTCNotificationType;
  /**
   * The kind of call the local member intends to take part in: `"m.audio"`
   * or `"m.video"`. Carried by the membership as a field of its own.
   */
  callIntent?: RTCCallIntent;
  /**
   * Whatever the application wants to say about itself in the membership,
   * under namespaced keys. Opaque to the SDK.
   */
  applicationData?: Record<string, unknown>;
  /** Timings the host has configured; the defaults otherwise. */
  timings?: Partial<SessionTimings>;
  /** Limits on what is published; LiveKit's defaults otherwise. */
  mediaQuality?: MediaQuality;
  /**
   * Whether remote video is received from the first connection on, as
   * `setReceiveVideo` would set it. True when left out.
   */
  receiveVideo?: boolean;
  /**
   * Use this transport instead of asking the homeserver. Any shape the
   * backend serves: for LiveKit a `url`, a `livekit_service_url` or both.
   */
  transport?: Transport;
  /** Use this transport when the homeserver advertises none of the backend's type. */
  fallbackTransport?: Transport;
  /**
   * What carries the media. LiveKit, configured from the options above, when
   * left out; see `createLivekitBackend` for building one with other options.
   */
  mediaBackend?: MediaBackendFactory;
}

/**
 * The homeserver link that is down, in the order they depend on each other:
 * without sync the membership is unknowable, and without a confirmed
 * membership the delayed leave cannot be refreshed.
 */
export type MatrixDisconnectReason = "sync" | "membership" | "probablyLeft";

/**
 * The MatrixRTC state of the participation.
 * If you're looking for the state of the media connections, see the local
 * member's `mediaConnection$` for our own `BackendConnection`, or
 * `mediaConnections$` for all of them.
 */
export type ParticipationState =
  /** Asking the homeserver for a transport, or preparing it. */
  | { kind: "waitingForTransport" }
  /** Transport known; joining the session. */
  | { kind: "connecting" }
  /** Membership joined. Says nothing about the media: that may still be connecting. */
  | { kind: "connected" }
  /** Was connected and a homeserver link is down. Back to `connected` or on to `failed`. */
  | { kind: "reconnecting"; reason: MatrixDisconnectReason }
  /**
   * The participation ended with an error, the membership's or the local
   * media connection's. Terminal unless `left`. After a media error the
   * membership is still in the room until `leave()`. A failed publication is
   * not fatal: the member can still receive, so it stays on the local
   * member's media.
   */
  | { kind: "failed"; error: MatrixRTCError }
  /** `leave()` was called. Terminal. */
  | { kind: "left" };

/**
 * How the SFUs rate our own connection: the worst over every SFU the
 * participation is connected to. "pending" while there is no rating to act on:
 * before any SFU has rated us, and while any SFU connection is reconnecting,
 * disconnected or failed. The connection is poor while it is "poor" or "lost".
 */
export type CombinedConnectionQuality = "pending" | ConnectionQuality;

/** The span between our `join()` of a slot and our `leave()`. */
export interface RTCParticipation {
  /** Required slot information (no `join` fn and `participation`) */
  readonly slot: ParticipationSlot;
  /** Sends the leave, tears the connections down and ends the participation. */
  leave(): void;
  state$: Behavior<ParticipationState>;

  /** Null until our own membership has been seen in the room. */
  localMember$: Behavior<LocalRTCMember | null>;
  /**
   * The slot's other members, each with the media this participation carries
   * for it. A call view needs nothing but this and `localMember$` to render.
   */
  remoteMembers$: Behavior<RemoteRTCMember[]>;

  /**
   * Publishes a source and resolves with its track, which also shows up in
   * `localMember$.tracks$`. Works from the moment `join()` returns: before the
   * transport is connected.
   */
  publish(
    request: PublishRequest,
  ): Promise<LocalAudioMediaTrack | LocalVideoMediaTrack>;
  /** Removes one of our publications; a screen share takes its audio with it. */
  unpublish(source: MediaSource): Promise<void>;

  /**
   * Whether the slot has grown large enough that MatrixRTC has stopped
   * rotating the media encryption key.
   */
  keyRotationSuppressed$: Behavior<boolean>;

  /** Every media connection the participation holds, whatever its state. */
  mediaConnections$: Behavior<BackendConnection[]>;

  /**
   * The worst rating any SFU gives our own connection, over every transport
   * we are connected to; "pending" before any has rated us and while any
   * connection is down. See `CombinedConnectionQuality`.
   */
  allConnectionsQuality$: Behavior<CombinedConnectionQuality>;

  /**
   * Plays the members' audio on this device from now on. Rejects where the
   * browser cannot switch to it. A host that routes audio itself, or leaves
   * the browser's choice, never calls it.
   */
  setAudioOutputDeviceId(deviceId: string): Promise<void>;

  /**
   * Which remote video is received (on all connections), including transports
   * connected later and after a reconnection:
   * - true (the default): every remote video, in full.
   * - false: no remote camera; screen shares at their lowest layer.
   * Audio is always received.
   */
  setReceiveVideo(receive: boolean): void;

  /**
   * Sends a short text to every member on the local transport, over a
   * reliable data channel beside the media. A packet holds about 15 KiB;
   * anything larger belongs in a room event. Rejects while the local
   * transport is not connected. Encrypted on the wire like the media, but
   * not end to end with the media key.
   */
  sendData(topic: string, text: string): Promise<void>;
  /**
   * What remote members sent with `sendData`, on every transport the
   * participation is connected to. A message from an identity that is not a
   * member is dropped, so a host only ever hears from attested members.
   */
  data$: Observable<DataMessage>;
}

/** One `sendData` call as it arrives at a remote member. */
export interface DataMessage {
  member: RemoteRTCMember;
  topic: string;
  text: string;
}

// ---------------------------------------------------------------------------
// Transports

/**
 * The media connection to one transport: how a host reads whether media
 * flows, which `ParticipationState` does not say.
 */
export interface BackendConnection {
  /** The transport as it appears in memberships. */
  transport: Transport;
  /**
   * The homeserver that operates the transport: the one the transport names,
   * else the one of the member advertising it. Two connections may share a
   * `transport` and differ only in this.
   */
  serverName: string;
  /** `Uninitialized` while the backend holds no connection for the transport. */
  state: MediaConnectionState | Error;
  /**
   * What the backend fetched to connect; undefined until it has, and again
   * after the connection stops. One object per fetch, so that a change of
   * state does not read as a change of this.
   */
  resolved: ResolvedTransport | undefined;
  /**
   * How this SFU rates our own connection to it; null until it rates us. A
   * rating held through a reconnect stays until the SFU sends another.
   */
  quality: ConnectionQuality | null;
}

/** An SFU's rating of a connection to it. */
export type ConnectionQuality = "excellent" | "good" | "poor" | "lost";

export type ResolvedTransport =
  | {
      type: "livekit";
      /** The SFU websocket url, as opposed to the JWT service url in `transport`. */
      url: string;
      /** A secret: fit for a developer panel, never for a log line. */
      token: string;
      roomAlias: string;
      identity: string;
    }
  | { type: string; [key: string]: unknown };

// ---------------------------------------------------------------------------
// Members

/** A membership in the slot, with what the SDK derives from it. No media. */
export interface RTCMember {
  local: boolean;
  /**
   * The identity this member is known by on its transport for matching
   * purposes, read off the membership: `${userId}:${deviceId}`. A stable key
   * per membership and a debug label for a host; the SDK matches media
   * against `backendIdentities`, not this.
   */
  rtcBackendIdentity: string;
  /**
   * Every identity this member may publish under on its transport: the
   * participant identity the SFU sees, and the sender of its data packets.
   * One per authentication flow the member's transport allows, so a
   * transport with both a `url` and a `livekit_service_url` lists the hashed
   * and the legacy identity, and the backend matches whichever shows up.
   * Opaque to a host.
   */
  backendIdentities: readonly string[];
  userId: string;
  deviceId: string;
  /** The membership's own id; what the Matrix 2.0 identity is derived from. */
  memberId: string;
  /**
   * The Matrix event currently carrying the membership, which events about
   * it (reactions, raised hands) relate to. Changes when the membership is
   * sent again while the member stays the same.
   */
  matrixEventId$: Behavior<string>;
  /**
   * The media connection to the transport this member is on; undefined when
   * the membership names none. On a slot's member it only names the
   * transport: `Uninitialized`, nothing resolved. A participation's local and
   * remote members carry the connection itself once the backend holds one,
   * the same object as its entry in `mediaConnections$`.
   */
  mediaConnection$: Behavior<BackendConnection | undefined>;
  /** What the member's application says about itself, e.g. `intent`. */
  applicationData$: Behavior<Record<string, unknown>>;

  displayName$: Behavior<string>;
  avatarUrl$: Behavior<string | undefined>;
}

export interface RemoteRTCMember extends RTCMember, MemberMedia {
  local: false;
}

/** Our member: the same as a remote one, with tracks that carry the controls. */
export interface LocalRTCMember extends RTCMember, LocalMemberMedia {
  local: true;
}
