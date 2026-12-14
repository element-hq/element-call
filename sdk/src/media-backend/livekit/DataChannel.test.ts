/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { EventEmitter } from "events";
import {
  ConnectionState as LivekitConnectionState,
  type RemoteParticipant,
  RoomEvent,
} from "livekit-client";
import { BehaviorSubject } from "rxjs";
import { describe, expect, it, vi } from "vitest";

import { constant } from "../../reactive/Behavior";
import { Epoch } from "../../reactive/ObservableScope";
import { testScope } from "../../utils/test";
import { type DataPacket } from "../api";
import { resolvedKey } from "./auth/types";
import { type Connection, type ConnectionState } from "./Connection";
import { ConnectionMap } from "./ConnectionMap";
import { createDataChannel$ } from "./DataChannel";
import { sfuConfig } from "./test";
import { TransportResolutions } from "./TransportResolutions";

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

const connected: ConnectionState = {
  state: "authenticated",
  livekitState: LivekitConnectionState.Connected,
};

function fakeConnection(
  url: string,
  state: ConnectionState = connected,
): {
  connection: Connection;
  room: EventEmitter;
  publishData: ReturnType<typeof vi.fn>;
} {
  const room = new EventEmitter();
  const publishData = vi.fn(async () => Promise.resolve());
  const connection = {
    key: resolvedKey(sfuConfig(url)),
    state$: constant(state),
    livekitRoom: Object.assign(room, { localParticipant: { publishData } }),
  } as unknown as Connection;
  return { connection, room, publishData };
}

function setup(connections: Connection[]): {
  received: DataPacket[];
  connections$: BehaviorSubject<Epoch<ConnectionMap>>;
  sendData: (topic: string, text: string) => Promise<void>;
} {
  const data = new ConnectionMap(new TransportResolutions(true, []));
  for (const connection of connections) data.add(connection, []);
  const connections$ = new BehaviorSubject(new Epoch(data));
  const { data$, sendData } = createDataChannel$({
    scope: testScope(),
    connectionMap$: connections$,
    connection$: constant(connections[0] ?? null),
  });
  const received: DataPacket[] = [];
  data$.subscribe((message) => received.push(message));
  return { received, connections$, sendData };
}

describe("data$", () => {
  it("delivers a packet with its sender, topic and text", () => {
    const { connection, room } = fakeConnection("https://sfu");
    const { received } = setup([connection]);

    room.emit(
      RoomEvent.DataReceived,
      encode("hello"),
      { identity: "alice" } as RemoteParticipant,
      undefined,
      "chat",
    );

    expect(received).toEqual([
      { senderId: "alice", topic: "chat", text: "hello" },
    ]);
  });

  it("drops packets from the server", () => {
    const { connection, room } = fakeConnection("https://sfu");
    const { received } = setup([connection]);

    room.emit(RoomEvent.DataReceived, encode("server"), undefined);

    expect(received).toEqual([]);
  });

  it("listens on every connection, including ones added later", () => {
    const first = fakeConnection("https://sfu-1");
    const second = fakeConnection("https://sfu-2");
    const { received, connections$ } = setup([first.connection]);

    const data = new ConnectionMap(new TransportResolutions(true, []));
    data.add(first.connection, []);
    data.add(second.connection, []);
    connections$.next(new Epoch(data, 1));

    first.room.emit(RoomEvent.DataReceived, encode("one"), {
      identity: "alice",
    } as RemoteParticipant);
    second.room.emit(RoomEvent.DataReceived, encode("two"), {
      identity: "bob",
    } as RemoteParticipant);

    expect(received.map((m) => [m.senderId, m.text])).toEqual([
      ["alice", "one"],
      ["bob", "two"],
    ]);
  });
});

describe("sendData", () => {
  it("publishes the text as a reliable packet on the local connection", async () => {
    const { connection, publishData } = fakeConnection("https://sfu");
    const { sendData } = setup([connection]);

    await sendData("chat", "hello");

    expect(publishData).toHaveBeenCalledWith(encode("hello"), {
      reliable: true,
      topic: "chat",
    });
  });

  it("rejects while the local transport is not connected", async () => {
    const { connection, publishData } = fakeConnection("https://sfu", {
      state: "initialized",
    });
    const { sendData } = setup([connection]);

    await expect(sendData("chat", "hello")).rejects.toThrow("not connected");
    expect(publishData).not.toHaveBeenCalled();
  });
});
