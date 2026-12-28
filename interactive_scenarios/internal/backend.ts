/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MediaSource } from "@element-hq/matrixrtc-sdk";
import { type MatrixEvent } from "matrix-js-sdk";
import { EventType } from "matrix-js-sdk/lib/@types/event";
import { type Transport } from "matrix-js-sdk/lib/matrixrtc";
import { SyncState } from "matrix-js-sdk/lib/sync";

import { type CallMatrixBackend } from "../../src/CallMatrixBackend";
import { identityOf, type Person, person, SERVER_NAME } from "./helper";
import { createScenarioLog, type ScenarioLog } from "./log";
import {
  callDeclineContent,
  callNotificationContent,
  CALL_SLOT_ID,
  legacyMembershipContent,
  legacyMembershipStateKey,
  raisedHandContent,
  reactionContent,
  slotContent,
  STICKY_MEMBERSHIP_MS,
  stickyLeaveContent,
  stickyMembershipContent,
} from "./matrix/events";
import {
  createMemoryMatrix,
  type MemoryMatrix,
} from "./matrix/MemoryMatrixBackend";
import {
  createMockLivekitMediaBackend,
  type MockLivekitMediaBackend,
} from "./media/MockLivekitMediaBackend";

/** How a remote client writes its membership. The call reads both. */
export type MembershipMode = "legacy" | "sticky";

export interface JoinCallOptions {
  /** Publish a microphone. Default true. */
  audio?: boolean;
  /** Publish a camera. Default true. */
  video?: boolean;
  mode?: MembershipMode;
  /**
   * The id of a sticky membership, in place of the one made from the device.
   * A second join under another id leaves the first membership in the room:
   * a client that came back without having left.
   */
  memberId?: string;
  /** The SFU the member publishes on; the homeserver's own where left out. */
  transport?: Transport;
}

/**
 * Everything a scenario does to the world around the call. Each method is one
 * thing that happens in a real call, on the Matrix side, the media side, or
 * both, written to the log as it happens.
 */
export interface ScenarioActions {
  /** Puts someone in the room. Nobody can be in the call without. */
  addRoomMember(who: Person): void;
  removeRoomMember(who: Person): void;
  changeProfile(who: Person, displayName: string, avatarUrl?: string): void;
  renameRoom(name: string): void;

  /** Only the Matrix half of a join: a member that is "waiting for media". */
  sendRTCMembership(who: Person, options?: JoinCallOptions): MatrixEvent;
  /** Only the Matrix half of a leave. */
  removeRTCMembership(who: Person): void;
  /** Joins the room where needed, sends the membership, connects and publishes. */
  joinCall(who: Person, options?: JoinCallOptions): void;
  /** Leaves the SFU and removes the membership. */
  leaveCall(who: Person): void;
  /** Leaves the SFU while the membership stays: a client that crashed. */
  vanish(who: Person): void;
  /** Everyone with a membership the scenario sent. */
  inCall(): Person[];
  /** Everyone the scenario has put in the room or the call so far. */
  people(): Person[];
  setSlotStatus(status: "open" | "closed"): void;

  mute(who: Person, source: MediaSource, muted: boolean): void;
  setSpeaking(who: Person, speaking: boolean): void;
  startScreenShare(who: Person): void;
  stopScreenShare(who: Person): void;

  sendReaction(who: Person, emoji: string, name?: string): void;
  raiseHand(who: Person): void;
  lowerHand(who: Person): void;
  /** Rings or notifies the local user for `who`'s call. Returns the event to decline. */
  sendCallNotification(who: Person, type: "ring" | "notification"): MatrixEvent;
  declineCall(who: Person, notification: MatrixEvent): void;

  /** The homeserver becomes unreachable: sync stops and requests fail. */
  goOffline(): void;
  comeOnline(): void;
  /** The media connection drops and returns after `ms`. */
  dropMediaConnection(ms: number): void;
}

/**
 * A scenario's backend: the Matrix client and room the call is given, the
 * media backend beside them, and the controls for the world around the call.
 */
export interface ScenarioBackend extends CallMatrixBackend, ScenarioActions {
  /** The local user. */
  me: Person;
  mediaBackend: MockLivekitMediaBackend;
  /** The homeserver's side, for what `ScenarioActions` does not cover. */
  matrix: MemoryMatrix;
  log: ScenarioLog;
  /** Stops every timer of the backend. */
  dispose(): void;
}

export interface ScenarioBackendOptions {
  me?: Person;
  roomName?: string;
}

interface CallMember {
  who: Person;
  mode: MembershipMode;
  membershipEventId: string;
  raisedHandEventId?: string;
}

export function createScenarioBackend({
  me = person("You", "LOCAL"),
  roomName = "Scenario room",
}: ScenarioBackendOptions = {}): ScenarioBackend {
  const log = createScenarioLog();
  const matrix = createMemoryMatrix({
    ...me,
    roomId: `!scenario:${SERVER_NAME}`,
    roomName,
    log,
  });
  const mediaBackend = createMockLivekitMediaBackend({
    log,
    localLabel: me.displayName,
  });
  const callMembers = new Map<string, CallMember>();
  const known = new Map<string, Person>();
  const remote = (who: Person): ReturnType<MockLivekitMediaBackend["remote"]> =>
    mediaBackend.remote(identityOf(who), who.displayName);

  const actions: ScenarioActions = {
    addRoomMember(who): void {
      known.set(identityOf(who), who);
      matrix.setRoomMember({ ...who, membership: "join" });
    },
    removeRoomMember(who): void {
      matrix.setRoomMember({ ...who, membership: "leave" });
    },
    changeProfile(who, displayName, avatarUrl): void {
      matrix.setRoomMember({
        ...who,
        displayName,
        avatarUrl,
        membership: "join",
      });
    },
    renameRoom: (name) => matrix.setRoomName(name),

    sendRTCMembership(who, { mode = "legacy", transport, memberId } = {}) {
      known.set(identityOf(who), who);
      const sfu = transport ?? matrix.snapshot().transports[0];
      const event =
        mode === "sticky"
          ? matrix.sendStickyEvent(
              who.userId,
              EventType.RTCMembershipStable,
              stickyMembershipContent(who, sfu, memberId),
              STICKY_MEMBERSHIP_MS,
            )
          : matrix.sendStateEvent(
              who.userId,
              EventType.GroupCallMemberPrefix,
              legacyMembershipStateKey(who),
              legacyMembershipContent(who, sfu),
            );
      callMembers.set(identityOf(who), {
        who,
        mode,
        membershipEventId: event.getId()!,
      });
      return event;
    },
    removeRTCMembership(who): void {
      const member = callMembers.get(identityOf(who));
      if (member === undefined) return;
      callMembers.delete(identityOf(who));
      if (member.mode === "sticky")
        matrix.sendStickyEvent(
          who.userId,
          EventType.RTCMembershipStable,
          stickyLeaveContent(who),
          STICKY_MEMBERSHIP_MS,
        );
      else
        matrix.sendStateEvent(
          who.userId,
          EventType.GroupCallMemberPrefix,
          legacyMembershipStateKey(who),
          {},
        );
    },
    joinCall(who, options = {}): void {
      const { audio = true, video = true } = options;
      if (!matrix.backend.hasMembershipState(who.userId, "join"))
        actions.addRoomMember(who);
      actions.sendRTCMembership(who, options);
      remote(who).connect();
      if (audio) remote(who).publish("microphone");
      if (video) remote(who).publish("camera");
    },
    leaveCall(who): void {
      remote(who).disconnect();
      actions.removeRTCMembership(who);
    },
    vanish: (who) => remote(who).disconnect(),
    inCall: () => [...callMembers.values()].map(({ who }) => who),
    people: () => [...known.values()],
    setSlotStatus(status): void {
      matrix.sendStateEvent(
        me.userId,
        EventType.RTCSlot,
        CALL_SLOT_ID,
        slotContent(status),
      );
    },

    mute: (who, source, muted) => remote(who).setMuted(source, muted),
    setSpeaking: (who, speaking) => remote(who).setSpeaking(speaking),
    startScreenShare(who): void {
      remote(who).publish("screenShare");
      remote(who).publish("screenShareAudio");
    },
    stopScreenShare(who): void {
      remote(who).unpublish("screenShare");
      remote(who).unpublish("screenShareAudio");
    },

    sendReaction(who, emoji, name = "generic"): void {
      const member = callMembers.get(identityOf(who));
      if (member === undefined) return;
      const { type, content } = reactionContent(
        member.membershipEventId,
        emoji,
        name,
      );
      matrix.sendTimelineEvent(who.userId, type, content);
    },
    raiseHand(who): void {
      const member = callMembers.get(identityOf(who));
      if (member === undefined || member.raisedHandEventId !== undefined)
        return;
      const { type, content } = raisedHandContent(member.membershipEventId);
      member.raisedHandEventId = matrix
        .sendTimelineEvent(who.userId, type, content)
        .getId();
    },
    lowerHand(who): void {
      const member = callMembers.get(identityOf(who));
      if (member?.raisedHandEventId === undefined) return;
      matrix.redactEvent(who.userId, member.raisedHandEventId);
      member.raisedHandEventId = undefined;
    },
    sendCallNotification(who, type) {
      const member = callMembers.get(identityOf(who));
      return matrix.sendTimelineEvent(
        who.userId,
        EventType.RTCNotification,
        callNotificationContent(member?.membershipEventId ?? "", type, [
          me.userId,
        ]),
      );
    },
    declineCall(who, notification): void {
      matrix.sendTimelineEvent(
        who.userId,
        EventType.RTCDecline,
        callDeclineContent(notification.getId()!),
      );
    },

    goOffline(): void {
      matrix.setOffline(true);
      matrix.setSyncState(SyncState.Reconnecting);
      matrix.setSyncState(SyncState.Error);
    },
    comeOnline(): void {
      matrix.setOffline(false);
      matrix.setSyncState(SyncState.Syncing);
    },
    dropMediaConnection: (ms) => mediaBackend.local.dropAndReconnect(ms),
  };

  // Descriptors rather than a spread: `name` is read through to the room
  return Object.defineProperties(
    { ...actions, me, mediaBackend, matrix, log, dispose: matrix.dispose },
    Object.getOwnPropertyDescriptors(matrix.backend),
  ) as ScenarioBackend;
}
