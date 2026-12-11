/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/** LiveKit test doubles shared by the backend's unit tests. Not part of the package. */

import EventEmitter from "events";
import {
  ConnectionState as LivekitConnectionState,
  type LocalParticipant,
  type RemoteParticipant,
  type RemoteTrackPublication,
  type Room as LivekitRoom,
  RoomEvent,
} from "livekit-client";
import { type UnstableLivekitTransport } from "matrix-js-sdk/lib/matrixrtc";
import { type MockedObject, vi } from "vitest";

import { mockEmitter } from "../../utils/test";
import { type SFUConfig } from "./auth";

export const exampleServiceUrl = "https://lk.example.org";

export const exampleTransport: UnstableLivekitTransport = {
  type: "livekit",
  livekit_service_url: exampleServiceUrl,
};

export function mockRemoteParticipant(
  participant: Partial<RemoteParticipant>,
): RemoteParticipant {
  return {
    isLocal: false,
    setVolume() {},
    getTrackPublication: () =>
      ({}) as Partial<RemoteTrackPublication> as RemoteTrackPublication,
    // this will only get used for `getTrackPublications().length`
    getTrackPublications: () => [0],
    ...mockEmitter(),
    ...participant,
  } as RemoteParticipant;
}

/** What a token for `identity` in `room` on the SFU at `url` resolves to. */
export function sfuConfig(
  url: string,
  room = "room",
  identity = "identity",
): SFUConfig {
  return {
    url,
    jwt: `token for ${identity} in ${room} on ${url}`,
    livekitAlias: room,
    livekitIdentity: identity,
  };
}

/**
 * A LiveKit room that never reaches for the network. It emits what is emitted
 * on it, and its `connect` and `disconnect` resolve at once unless a test
 * says otherwise.
 */
export function fakeLivekitRoom(
  localParticipant: Partial<LocalParticipant> = {},
): MockedObject<LivekitRoom> {
  const emitter = new EventEmitter();
  return vi.mocked<LivekitRoom>({
    connect: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn().mockResolvedValue(undefined),
    remoteParticipants: new Map(),
    localParticipant,
    state: LivekitConnectionState.Disconnected,
    on: emitter.on.bind(emitter),
    off: emitter.off.bind(emitter),
    addListener: emitter.addListener.bind(emitter),
    removeListener: emitter.removeListener.bind(emitter),
    removeAllListeners: emitter.removeAllListeners.bind(emitter),
    setE2EEEnabled: vi.fn().mockResolvedValue(undefined),
    emit: (eventName: string | symbol, ...args: unknown[]) =>
      emitter.emit(eventName, ...args),
  } as unknown as LivekitRoom);
}

/** Moves a fake room to a LiveKit connection state, as livekit-client would. */
export function setLivekitState(
  room: MockedObject<LivekitRoom>,
  state: LivekitConnectionState,
): void {
  room.state = state;
  room.emit(RoomEvent.ConnectionStateChanged, state);
}
