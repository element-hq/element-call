/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, it, vi } from "vitest";
import { EventStatus, EventType, MsgType } from "matrix-js-sdk";
import { type RoomMessageEventContent } from "matrix-js-sdk/lib/@types/events";

import { sendWithoutBlockingRoom } from "./sendWithoutBlockingRoom";
import { clientWithHomeserver } from "./utils/test";

const message: RoomMessageEventContent = {
  msgtype: MsgType.Text,
  body: "Hello",
};

it("leaves the room open after a send that fails", async () => {
  const { client, room, respond } = clientWithHomeserver();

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
  const { client, room, respond } = clientWithHomeserver();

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
