/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, it, vi } from "vitest";
import {
  createClient,
  EventStatus,
  EventType,
  type MatrixClient,
  MsgType,
  PendingEventOrdering,
  Room,
} from "matrix-js-sdk";
import { type RoomMessageEventContent } from "matrix-js-sdk/lib/@types/events";

import { sendWithoutBlockingRoom } from "./sendWithoutBlockingRoom";

const message: RoomMessageEventContent = {
  msgtype: MsgType.Text,
  body: "Hello",
};

it("leaves the room open after a send that fails", async () => {
  const { client, room, respond } = setup();

  respond(403);
  await expect(
    sendWithoutBlockingRoom(client, room, async (txnId) =>
      client.sendEvent(room.roomId, EventType.RoomMessage, message, txnId),
    ),
  ).rejects.toThrow();
  expect(room.getPendingEvents()).toEqual([]);

  respond(200);
  await expect(
    client.sendEvent(room.roomId, EventType.RoomMessage, message),
  ).resolves.toEqual({ event_id: "$sent" });
});

it("without it, the room is blocked by an unsent echo", async () => {
  const { client, room, respond } = setup();

  respond(403);
  await expect(
    client.sendEvent(room.roomId, EventType.RoomMessage, message),
  ).rejects.toThrow();
  expect(room.getPendingEvents().map((e) => e.status)).toEqual([
    EventStatus.NOT_SENT,
  ]);

  respond(200);
  await expect(
    client.sendEvent(room.roomId, EventType.RoomMessage, message),
  ).rejects.toThrow("Event blocked by other events not yet sent");
});

it("leaves alone an echo that is not unsent", async () => {
  const client = { cancelPendingEvent: vi.fn() };
  const room = {
    getEventForTxnId: vi.fn().mockReturnValue({ status: EventStatus.SENDING }),
  };

  await expect(
    sendWithoutBlockingRoom(client, room, async () =>
      Promise.reject(new Error("failed")),
    ),
  ).rejects.toThrow("failed");
  expect(client.cancelPendingEvent).not.toHaveBeenCalled();
});

/** A client whose room keeps its unsent events apart, as Element Web's does. */
function setup(): {
  client: MatrixClient;
  room: Room;
  respond: (status: 200 | 403) => void;
} {
  let status = 200;
  const client = createClient({
    baseUrl: "https://matrix.example.org",
    userId: "@alice:example.org",
    deviceId: "DEVICE",
    accessToken: "token",
    fetchFn: async () =>
      Promise.resolve(
        status === 200
          ? Response.json({ event_id: "$sent" })
          : Response.json(
              { errcode: "M_FORBIDDEN", error: "Forbidden" },
              { status },
            ),
      ),
  });
  const room = new Room("!room:example.org", client, "@alice:example.org", {
    pendingEventOrdering: PendingEventOrdering.Detached,
  });
  client.store.storeRoom(room);
  return {
    client,
    room,
    respond: (next): void => {
      status = next;
    },
  };
}
