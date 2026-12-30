/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type IContent } from "matrix-js-sdk";
import { EventType, RelationType } from "matrix-js-sdk/lib/@types/event";
import { type Transport } from "matrix-js-sdk/lib/matrixrtc";

import { ElementCallReactionEventType } from "../../../src/reactions";
import { type Person } from "../helper";

// The contents of the events a call reads, as other clients send them.

export const CALL_SLOT_ID = "m.call#ROOM";

/** How long a sticky membership stays without being sent again. */
export const STICKY_MEMBERSHIP_MS = 60 * 60 * 1000;

/** The state key of a membership sent as a state event. */
export function legacyMembershipStateKey({ userId, deviceId }: Person): string {
  return `_${userId}_${deviceId}_m.call`;
}

/** A membership as a state event: what a client in compatibility mode sends. */
export function legacyMembershipContent(
  { deviceId }: Person,
  transport: Transport,
): IContent {
  return {
    application: "m.call",
    call_id: "",
    scope: "m.room",
    device_id: deviceId,
    expires: 4 * 60 * 60 * 1000,
    focus_active: { type: "livekit", focus_selection: "multi_sfu" },
    foci_preferred: [transport],
  };
}

/** A membership as a sticky event: what a Matrix 2.0 client sends. */
export function stickyMembershipContent(
  { userId, deviceId }: Person,
  transport: Transport,
): IContent {
  const memberId = stickyMemberId({ userId, deviceId });
  return {
    slot_id: CALL_SLOT_ID,
    member: {
      user_id: userId,
      device_id: deviceId,
      id: memberId,
      membership: "join",
    },
    application: { type: "m.call" },
    transports: { published: [transport], can_subscribe: [transport.type] },
    msc4354_sticky_key: memberId,
  };
}

export function stickyLeaveContent(
  person: Pick<Person, "userId" | "deviceId">,
): IContent {
  const memberId = stickyMemberId(person);
  return {
    slot_id: CALL_SLOT_ID,
    member: { id: memberId, membership: "leave" },
    msc4354_sticky_key: memberId,
  };
}

function stickyMemberId({
  userId,
  deviceId,
}: Pick<Person, "userId" | "deviceId">): string {
  return `${userId}:${deviceId}`;
}

export function slotContent(status: "open" | "closed"): IContent {
  return { status, application: { type: "m.call" } };
}

/** An emoji shown over the member whose membership event it refers to. */
export function reactionContent(
  membershipEventId: string,
  emoji: string,
  name: string,
): { type: string; content: IContent } {
  return {
    type: ElementCallReactionEventType,
    content: {
      "m.relates_to": {
        rel_type: RelationType.Reference,
        event_id: membershipEventId,
      },
      emoji,
      name,
    },
  };
}

/** A raised hand: redact the event to lower it. */
export function raisedHandContent(membershipEventId: string): {
  type: string;
  content: IContent;
} {
  return {
    type: EventType.Reaction,
    content: {
      "m.relates_to": {
        rel_type: RelationType.Annotation,
        event_id: membershipEventId,
        key: "🖐️",
      },
    },
  };
}

/** What a caller sends with its join so that the others are notified or rung. */
export function callNotificationContent(
  membershipEventId: string,
  notificationType: "ring" | "notification",
  mentionedUserIds: string[],
): IContent {
  return {
    slot_id: CALL_SLOT_ID,
    "m.mentions": { user_ids: mentionedUserIds, room: false },
    notification_type: notificationType,
    "m.relates_to": {
      rel_type: RelationType.Reference,
      event_id: membershipEventId,
    },
    sender_ts: Date.now(),
    lifetime: 30_000,
  };
}

export function callDeclineContent(notificationEventId: string): IContent {
  return {
    "m.relates_to": {
      rel_type: RelationType.Reference,
      event_id: notificationEventId,
    },
  };
}
