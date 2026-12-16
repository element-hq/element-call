/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/** LiveKit test doubles shared by the backend's unit tests. Not part of the package. */

import {
  type RemoteParticipant,
  type RemoteTrackPublication,
} from "livekit-client";
import { type UnstableLivekitTransport } from "matrix-js-sdk/lib/matrixrtc";

import { mockEmitter } from "../../utils/test";
import { type SFUConfig, type SfuRoomKey } from "./auth";
import { sfuRoomKey } from "./auth/types";
import { type Connection } from "./Connection";
import { ConnectionMap } from "./ConnectionMap";
import { ResolvedTransportMap } from "./ResolvedTransports";

export const exampleServiceUrl = "https://lk.example.org";

export const exampleTransport: UnstableLivekitTransport = {
  type: "livekit",
  livekit_service_url: exampleServiceUrl,
};

/** A token for `room` on the SFU at `url`, as a transport resolves to it. */
export function exampleSfuConfig(
  url = "wss://sfu.example.org",
  room = "room",
): SFUConfig {
  return { url, jwt: "jwt", livekitAlias: room, livekitIdentity: "identity" };
}

/** What a fake connection needs for a `ConnectionMap` to hold it. */
export function connectionTo(config: SFUConfig): {
  config: SFUConfig;
  key: SfuRoomKey;
} {
  return { config, key: sfuRoomKey(config) };
}

/**
 * A map holding `connections`, none of which sees a participant. The first
 * is the one we publish on: its token is what the local transport resolved to.
 */
export function connectionMapOf(...connections: Connection[]): ConnectionMap {
  if (connections.length === 0) return new ConnectionMap();
  const { config, key } = connections[0];
  return new ConnectionMap(
    new ResolvedTransportMap(
      {
        locator: { transport: exampleTransport, serverName: "example.org" },
        local: true,
        state: { state: "resolved", config, key },
      },
      [],
    ),
    connections.map((connection) => ({ connection, participants: [] })),
  );
}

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
    trackPublications: new Map(),
    ...mockEmitter(),
    ...participant,
  } as RemoteParticipant;
}
