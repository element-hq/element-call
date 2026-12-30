/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Behavior } from "@element-hq/matrixrtc-sdk";
import { ClientEvent, type IContent, MatrixEvent } from "matrix-js-sdk";
import { EventType } from "matrix-js-sdk/lib/@types/event";
import {
  ConnectionError,
  MatrixError,
} from "matrix-js-sdk/lib/http-api/errors";
import { type Transport } from "matrix-js-sdk/lib/matrixrtc";
import { MatrixEventEvent } from "matrix-js-sdk/lib/models/event";
import { RoomEvent } from "matrix-js-sdk/lib/models/room";
import { RoomStateEvent } from "matrix-js-sdk/lib/models/room-state";
import { RoomStickyEventsEvent } from "matrix-js-sdk/lib/models/room-sticky-events";
import { TypedEventEmitter } from "matrix-js-sdk/lib/models/typed-event-emitter";
import { SyncState } from "matrix-js-sdk/lib/sync";
import { BehaviorSubject } from "rxjs";

import { type CallMatrixBackend } from "../../../src/CallMatrixBackend";
import { type LogOrigin, type ScenarioLog } from "../log";

export interface MemoryMatrixOptions {
  userId: string;
  deviceId: string;
  displayName: string;
  roomId: string;
  roomName: string;
  log: ScenarioLog;
}

export interface RoomMemberInfo {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  membership: "join" | "invite" | "leave";
}

/** A client call the homeserver can be told to refuse. */
export type FailableCall =
  | "sendEvent"
  | "sendStateEvent"
  | "sendStickyEvent"
  | "sendDelayedEvent"
  | "updateDelayedEvent"
  | "getRTCTransports"
  | "getOpenIdToken";

export interface DelayedEventInfo {
  delayId: string;
  type: string;
  delayMs: number;
  /** When the homeserver sends it unless it is restarted first. */
  dueAt: number;
}

/** The homeserver's side of the room as the devtools show it. */
export interface MatrixSnapshot {
  syncState: SyncState;
  offline: boolean;
  roomName: string;
  members: RoomMemberInfo[];
  state: MatrixEvent[];
  sticky: MatrixEvent[];
  delayed: DelayedEventInfo[];
  /** What the homeserver advertises for publishing on. */
  transports: Transport[];
  timelineLength: number;
}

/**
 * A homeserver and one room of it, in memory: the Matrix half of a scenario's
 * backend. `backend` is what the call under test is given. Everything else is
 * the rest of the world: what other users and the server itself do.
 */
export interface MemoryMatrix {
  backend: CallMatrixBackend;
  /** Changes with every mutation; read `snapshot()` when it does. */
  revision$: Behavior<number>;
  snapshot(): MatrixSnapshot;

  setRoomMember(member: RoomMemberInfo): void;
  setRoomName(name: string): void;
  sendStateEvent(
    sender: string,
    type: string,
    stateKey: string,
    content: IContent,
  ): MatrixEvent;
  sendTimelineEvent(
    sender: string,
    type: string,
    content: IContent,
  ): MatrixEvent;
  sendStickyEvent(
    sender: string,
    type: string,
    content: IContent,
    durationMs: number,
  ): MatrixEvent;
  /** Drops a sticky event before its time, as if it had run out. */
  expireStickyEvent(eventId: string): void;
  redactEvent(sender: string, eventId: string): void;
  sendToDevice(sender: string, type: string, content: IContent): void;

  setSyncState(state: SyncState): void;
  /** While offline every request of the client fails with a connection error. */
  setOffline(offline: boolean): void;
  /** The next call of this kind is refused with `error`, then it works again. */
  failNext(call: FailableCall, error: Error): void;
  setUnstableFeature(feature: string, supported: boolean): void;
  setTransports(transports: Transport[]): void;
  /** Sends a scheduled delayed event now, as the homeserver does when it times out. */
  fireDelayedEvent(delayId: string): void;
  /** Clears every timer; the room is dead afterwards. */
  dispose(): void;
}

export const UNSTABLE_STICKY_EVENTS = "org.matrix.msc4354";
export const UNSTABLE_DELAYED_EVENTS = "org.matrix.msc4140";

const DEFAULT_TRANSPORT: Transport = {
  type: "livekit",
  livekit_service_url: "https://sfu.scenario.example",
};

interface DelayedEvent extends DelayedEventInfo {
  timer: ReturnType<typeof setTimeout>;
  send: () => void;
}

// The emitters are typed by the js-sdk classes they stand in for, which a
// hand-written room cannot name without being one
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Emitter = TypedEventEmitter<any, any>;

export function createMemoryMatrix({
  userId,
  deviceId,
  displayName,
  roomId,
  roomName,
  log,
}: MemoryMatrixOptions): MemoryMatrix {
  const clientEmitter: Emitter = new TypedEventEmitter();
  const roomEmitter: Emitter = new TypedEventEmitter();
  const revision$ = new BehaviorSubject(0);
  const changed = (): void => revision$.next(revision$.value + 1);

  const members = new Map<string, RoomMemberInfo>();
  const state = new Map<string, MatrixEvent>();
  const sticky = new Map<
    string,
    { event: MatrixEvent; timer: ReturnType<typeof setTimeout> }
  >();
  const delayed = new Map<string, DelayedEvent>();
  const timeline: MatrixEvent[] = [];
  const features = new Set([UNSTABLE_STICKY_EVENTS, UNSTABLE_DELAYED_EVENTS]);
  const failures = new Map<FailableCall, Error>();
  let transports: Transport[] = [DEFAULT_TRANSPORT];
  let syncState = SyncState.Syncing;
  let offline = false;
  let name = roomName;
  let nextId = 0;
  const serverName = userId.split(":").slice(1).join(":");

  // The js-sdk room state, as far as a call reads it
  const roomState = {
    getStateEvents(type: string, stateKey?: string) {
      if (stateKey !== undefined)
        return state.get(stateKeyOf(type, stateKey)) ?? null;
      return [...state.values()].filter((event) => event.getType() === type);
    },
  };

  const user = Object.assign(new TypedEventEmitter(), {
    userId,
    displayName,
    avatarUrl: undefined as string | undefined,
  });

  setRoomMember({ userId, displayName, membership: "join" });

  const matrix: MemoryMatrix = {
    // Hand-written against the two `Pick`s `CallMatrixBackend` is made of.
    // The js-sdk signatures carry overloads and classes (`Room`, `RoomState`,
    // `User`) only the js-sdk can construct, so the object is checked by the
    // tests that run a real slot on it rather than by the compiler.
    backend: {
      clientEmitter,
      roomEmitter,
      roomId,
      baseUrl: `https://${serverName}`,
      getUserId: () => userId,
      getDeviceId: () => deviceId,
      getDomain: () => serverName,
      getSyncState: () => syncState,
      getUser: (id: string) => (id === userId ? user : null),
      getCrypto: () => undefined,
      fetchCapabilities: async () => Promise.resolve(capabilities()),
      getCachedCapabilities: capabilities,
      doesServerSupportUnstableFeature: async (feature: string) =>
        Promise.resolve(features.has(feature)),

      sendEvent: async (...args: unknown[]) => {
        // `(roomId, type, content)` or `(roomId, threadId, type, content)`
        const [type, content] = (
          typeof args[2] === "string" ? args.slice(2) : args.slice(1)
        ) as [string, IContent];
        request("sendEvent");
        const event = sendTimelineEvent(userId, type, content, "app");
        return Promise.resolve({ event_id: event.getId()! });
      },
      sendStateEvent: async (
        _roomId: string,
        type: string,
        content: IContent,
        stateKey = "",
      ) => {
        request("sendStateEvent");
        const event = sendStateEvent(userId, type, stateKey, content, "app");
        return Promise.resolve({ event_id: event.getId()! });
      },
      _unstable_sendStickyEvent: async (
        _roomId: string,
        durationMs: number,
        _threadId: string | null,
        type: string,
        content: IContent,
      ) => {
        request("sendStickyEvent");
        const event = sendStickyEvent(userId, type, content, durationMs, "app");
        return Promise.resolve({ event_id: event.getId()! });
      },
      _unstable_sendDelayedStateEvent: async (
        _roomId: string,
        delay: number | { delay: number },
        type: string,
        content: IContent,
        stateKey = "",
      ) => {
        request("sendDelayedEvent");
        return Promise.resolve(
          schedule(type, delayOf(delay), () =>
            sendStateEvent(userId, type, stateKey, content, "remote"),
          ),
        );
      },
      _unstable_sendStickyDelayedEvent: async (
        _roomId: string,
        durationMs: number,
        delay: number | { delay: number },
        _threadId: string | null,
        type: string,
        content: IContent,
      ) => {
        request("sendDelayedEvent");
        return Promise.resolve(
          schedule(type, delayOf(delay), () =>
            sendStickyEvent(userId, type, content, durationMs, "remote"),
          ),
        );
      },
      _unstable_restartScheduledDelayedEvent: async (delayId: string) => {
        request("updateDelayedEvent");
        const event = scheduled(delayId);
        arm(event);
        // Too frequent to be worth a timeline entry each
        changed();
        return Promise.resolve({});
      },
      _unstable_cancelScheduledDelayedEvent: async (delayId: string) => {
        request("updateDelayedEvent");
        const event = scheduled(delayId);
        clearTimeout(event.timer);
        delayed.delete(delayId);
        log.add("app", "delayed", `Cancelled delayed ${event.type}`, {
          delayId,
        });
        changed();
        return Promise.resolve({});
      },
      _unstable_sendScheduledDelayedEvent: async (delayId: string) => {
        request("updateDelayedEvent");
        scheduled(delayId);
        fireDelayedEvent(delayId);
        return Promise.resolve({});
      },
      redactEvent: async (_roomId: string, eventId: string) => {
        request("sendEvent");
        const redaction = redactEvent(userId, eventId, "app");
        return Promise.resolve({ event_id: redaction.getId()! });
      },
      decryptEventIfNeeded: async () => Promise.resolve(),
      encryptAndSendToDevice: async (
        type: string,
        devices: { userId: string; deviceId: string }[],
        payload: unknown,
      ) => {
        if (offline) throw new ConnectionError("Offline");
        log.add(
          "app",
          "to-device",
          `Sent ${type} to ${devices.length} devices`,
          {
            devices,
            payload,
          },
        );
        return Promise.resolve();
      },

      getRTCTransports: async () => {
        request("getRTCTransports");
        return Promise.resolve(transports);
      },
      getOpenIdToken: async () => {
        request("getOpenIdToken");
        return Promise.resolve({
          access_token: "scenario-openid-token",
          token_type: "Bearer",
          matrix_server_name: serverName,
          expires_in: 3600,
        });
      },
      getLivekitToken: async () =>
        Promise.resolve({ url: "wss://sfu.scenario.example", jwt: "scenario" }),
      delegateDelayedLeave: async (body: unknown) => {
        log.add(
          "app",
          "delayed",
          "Delegated the delayed leave to the SFU",
          body,
        );
        return Promise.resolve({});
      },

      setDisplayName: async (newName: string) => {
        user.displayName = newName;
        setRoomMember({ ...members.get(userId)!, displayName: newName }, "app");
        return Promise.resolve({});
      },
      setAvatarUrl: async (url: string) => {
        user.avatarUrl = url;
        setRoomMember({ ...members.get(userId)!, avatarUrl: url }, "app");
        return Promise.resolve({});
      },
      uploadContent: async () => {
        const uri = `mxc://${serverName}/upload${nextId++}`;
        log.add("app", "upload", `Uploaded content as ${uri}`);
        return Promise.resolve({ content_uri: uri });
      },

      get name() {
        return name;
      },
      getMxcAvatarUrl: () => null,
      getJoinRule: () => "public",
      getVersion: () => "11",
      getLiveTimeline: () => ({
        getState: () => roomState,
        getEvents: () => timeline,
      }),
      getMembersWithMembership: (membership: string) =>
        [...members.values()]
          .filter((member) => member.membership === membership)
          .map(roomMember),
      hasMembershipState: (id: string, membership: string) =>
        members.get(id)?.membership === membership,
      _unstable_getStickyEvents: () =>
        [...sticky.values()].map(({ event }) => event),
      relations: {
        getChildEventsForEvent: (
          eventId: string,
          relationType: string,
          type: string,
        ) => ({
          getRelations: () =>
            timeline.filter((event) => {
              const relation = event.getRelation();
              return (
                !event.isRedacted() &&
                event.getType() === type &&
                relation?.rel_type === relationType &&
                relation.event_id === eventId
              );
            }),
        }),
      },
    } as unknown as CallMatrixBackend,

    revision$,
    snapshot: () => ({
      syncState,
      offline,
      roomName: name,
      members: [...members.values()],
      state: [...state.values()],
      sticky: [...sticky.values()].map(({ event }) => event),
      delayed: [...delayed.values()].map(
        ({ delayId, type, delayMs, dueAt }) => ({
          delayId,
          type,
          delayMs,
          dueAt,
        }),
      ),
      transports,
      timelineLength: timeline.length,
    }),

    setRoomMember: (member) => setRoomMember(member, "remote"),
    setRoomName(newName): void {
      name = newName;
      log.add("remote", "room", `Room renamed to "${newName}"`);
      roomEmitter.emit(RoomEvent.Name, matrix.backend);
      changed();
    },
    sendStateEvent: (sender, type, stateKey, content) =>
      sendStateEvent(sender, type, stateKey, content, "remote"),
    sendTimelineEvent: (sender, type, content) =>
      sendTimelineEvent(sender, type, content, "remote"),
    sendStickyEvent: (sender, type, content, durationMs) =>
      sendStickyEvent(sender, type, content, durationMs, "remote"),
    expireStickyEvent(eventId): void {
      for (const [key, { event }] of sticky)
        if (event.getId() === eventId) removeSticky(key);
    },
    redactEvent: (sender, eventId) =>
      void redactEvent(sender, eventId, "remote"),
    sendToDevice(sender, type, content): void {
      log.add("remote", "to-device", `${sender} sent ${type}`, content);
      clientEmitter.emit(
        ClientEvent.ToDeviceEvent,
        new MatrixEvent({ type, sender, content }),
      );
    },

    setSyncState(next): void {
      if (next === syncState) return;
      const previous = syncState;
      syncState = next;
      log.add("remote", "sync", `Sync is ${next.toLowerCase()}`);
      clientEmitter.emit(ClientEvent.Sync, next, previous, {});
      changed();
    },
    setOffline(next): void {
      offline = next;
      log.add("remote", "sync", next ? "Requests fail" : "Requests work again");
      changed();
    },
    failNext: (call, error) => void failures.set(call, error),
    setUnstableFeature(feature, supported): void {
      if (supported) features.add(feature);
      else features.delete(feature);
    },
    setTransports(next): void {
      transports = next;
      log.add("remote", "transports", "Homeserver transports changed", next);
    },
    fireDelayedEvent,
    dispose(): void {
      for (const { timer } of sticky.values()) clearTimeout(timer);
      for (const { timer } of delayed.values()) clearTimeout(timer);
      sticky.clear();
      delayed.clear();
    },
  };
  return matrix;

  function capabilities(): Record<string, unknown> {
    return features.has(UNSTABLE_DELAYED_EVENTS)
      ? {
          "org.matrix.msc4140.delayed_events": {
            max_delay_ms: 24 * 60 * 60 * 1000,
            max_scheduled: 100,
          },
        }
      : {};
  }

  /** What every request starts with: the reasons the homeserver refuses it. */
  function request(call: FailableCall): void {
    if (offline) throw new ConnectionError("Offline");
    const failure = failures.get(call);
    if (failure === undefined) return;
    failures.delete(call);
    throw failure;
  }

  function createEvent(
    sender: string,
    type: string,
    content: IContent,
    extra: Record<string, unknown> = {},
  ): MatrixEvent {
    return new MatrixEvent({
      event_id: `$scenario-${nextId++}`,
      room_id: roomId,
      origin_server_ts: Date.now(),
      sender,
      type,
      content,
      ...extra,
    });
  }

  function setRoomMember(member: RoomMemberInfo, origin?: LogOrigin): void {
    const previous = members.get(member.userId);
    members.set(member.userId, member);
    if (origin !== undefined) {
      const what =
        previous?.membership === member.membership
          ? "changed their profile"
          : `is now "${member.membership}" in the room`;
      log.add(origin, "room", `${member.displayName} ${what}`, member);
    }
    const event = createEvent(
      member.userId,
      EventType.RoomMember,
      {
        membership: member.membership,
        displayname: member.displayName,
        avatar_url: member.avatarUrl,
      },
      { state_key: member.userId },
    );
    state.set(stateKeyOf(EventType.RoomMember, member.userId), event);
    roomEmitter.emit(
      RoomStateEvent.Members,
      event,
      roomState,
      roomMember(member),
    );
    roomEmitter.emit(RoomStateEvent.Update, roomState);
    changed();
  }

  function sendStateEvent(
    sender: string,
    type: string,
    stateKey: string,
    content: IContent,
    origin: LogOrigin,
  ): MatrixEvent {
    const event = createEvent(sender, type, content, { state_key: stateKey });
    const key = stateKeyOf(type, stateKey);
    const previous = state.get(key) ?? null;
    state.set(key, event);
    timeline.push(event);
    log.add(origin, "state", `${sender} set ${type}`, event.event);
    roomEmitter.emit(RoomStateEvent.Events, event, roomState, previous);
    roomEmitter.emit(RoomStateEvent.Update, roomState);
    roomEmitter.emit(
      RoomEvent.Timeline,
      event,
      matrix.backend,
      false,
      false,
      {},
    );
    changed();
    return event;
  }

  function sendTimelineEvent(
    sender: string,
    type: string,
    content: IContent,
    origin: LogOrigin,
  ): MatrixEvent {
    const event = createEvent(sender, type, content);
    timeline.push(event);
    log.add(origin, "timeline", `${sender} sent ${type}`, event.event);
    roomEmitter.emit(
      RoomEvent.Timeline,
      event,
      matrix.backend,
      false,
      false,
      {},
    );
    changed();
    return event;
  }

  function sendStickyEvent(
    sender: string,
    type: string,
    content: IContent,
    durationMs: number,
    origin: LogOrigin,
  ): MatrixEvent {
    const event = createEvent(sender, type, content, {
      msc4354_sticky: { duration_ms: durationMs },
    });
    timeline.push(event);
    const stickyKey: unknown = content.msc4354_sticky_key ?? content.sticky_key;
    // Without a key every event sticks on its own
    const key =
      typeof stickyKey === "string"
        ? `${type}|${sender}|${stickyKey}`
        : event.getId()!;
    const previous = sticky.get(key);
    if (previous) clearTimeout(previous.timer);
    sticky.set(key, {
      event,
      timer: setTimeout(() => removeSticky(key), durationMs),
    });
    log.add(origin, "sticky", `${sender} sent sticky ${type}`, event.event);
    roomEmitter.emit(
      RoomEvent.Timeline,
      event,
      matrix.backend,
      false,
      false,
      {},
    );
    if (previous)
      roomEmitter.emit(
        RoomStickyEventsEvent.Update,
        [],
        [{ current: event, previous: previous.event }],
        [],
      );
    else roomEmitter.emit(RoomStickyEventsEvent.Update, [event], [], []);
    changed();
    return event;
  }

  function removeSticky(key: string): void {
    const entry = sticky.get(key);
    if (entry === undefined) return;
    clearTimeout(entry.timer);
    sticky.delete(key);
    log.add("remote", "sticky", `Sticky ${entry.event.getType()} ran out`, {
      event_id: entry.event.getId(),
    });
    roomEmitter.emit(RoomStickyEventsEvent.Update, [], [], [entry.event]);
    changed();
  }

  function redactEvent(
    sender: string,
    eventId: string,
    origin: LogOrigin,
  ): MatrixEvent {
    const redaction = createEvent(
      sender,
      EventType.RoomRedaction,
      {},
      {
        redacts: eventId,
      },
    );
    timeline
      .find((event) => event.getId() === eventId)
      ?.makeRedacted(
        redaction,
        // Only read for the room version's redaction rules
        matrix.backend as never,
      );
    timeline.push(redaction);
    log.add(
      origin,
      "timeline",
      `${sender} redacted ${eventId}`,
      redaction.event,
    );
    roomEmitter.emit(RoomEvent.Redaction, redaction, matrix.backend);
    clientEmitter.emit(MatrixEventEvent.Decrypted, redaction);
    changed();
    return redaction;
  }

  function schedule(
    type: string,
    delayMs: number,
    send: () => void,
  ): { delay_id: string } {
    const delayId = `delay-${nextId++}`;
    const event: DelayedEvent = {
      delayId,
      type,
      delayMs,
      dueAt: 0,
      timer: undefined as unknown as DelayedEvent["timer"],
      send,
    };
    delayed.set(delayId, event);
    arm(event);
    log.add("app", "delayed", `Scheduled delayed ${type} in ${delayMs} ms`, {
      delayId,
    });
    changed();
    return { delay_id: delayId };
  }

  function arm(event: DelayedEvent): void {
    clearTimeout(event.timer);
    event.dueAt = Date.now() + event.delayMs;
    event.timer = setTimeout(
      () => fireDelayedEvent(event.delayId),
      event.delayMs,
    );
  }

  function scheduled(delayId: string): DelayedEvent {
    const event = delayed.get(delayId);
    if (event) return event;
    throw new MatrixError(
      { errcode: "M_NOT_FOUND", error: "No such delayed event" },
      404,
    );
  }

  function fireDelayedEvent(delayId: string): void {
    const event = delayed.get(delayId);
    if (event === undefined) return;
    clearTimeout(event.timer);
    delayed.delete(delayId);
    log.add(
      "remote",
      "delayed",
      `Delayed ${event.type} timed out and was sent`,
      {
        delayId,
      },
    );
    event.send();
    changed();
  }
}

function stateKeyOf(type: string, stateKey: string): string {
  return `${type}|${stateKey}`;
}

function delayOf(delay: number | { delay: number }): number {
  return typeof delay === "number" ? delay : delay.delay;
}

/** A js-sdk room member, as far as a call reads it. */
function roomMember(member: RoomMemberInfo): Record<string, unknown> {
  return {
    userId: member.userId,
    name: member.displayName,
    rawDisplayName: member.displayName,
    membership: member.membership,
    getMxcAvatarUrl: () => member.avatarUrl,
  };
}
