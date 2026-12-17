/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Transport } from "matrix-js-sdk/lib/matrixrtc";
import { describe, expect, it } from "vitest";

import {
  type BackendConnection,
  type ConnectionQuality,
  type CombinedConnectionQuality,
} from "./api";
import {
  describeCombinedConnectionQuality,
  combinedConnectionQuality,
} from "./combinedConnectionQuality";
import { MediaConnectionState } from "./media-backend/api";

const { Connected, Connecting, Disconnected, Initialized, Preparing } =
  MediaConnectionState;
const Reconnecting = MediaConnectionState.Reconnecting;
const failed = new Error("SFU gone");

describe("combinedConnectionQuality", () => {
  it.each<[string, BackendConnection[], CombinedConnectionQuality]>([
    ["no connection", [], "pending"],
    [
      "no rating at all",
      [own(Connected, null), peer(Connected, null)],
      "pending",
    ],
    ["our own SFU alone", [own(Connected, "good")], "good"],
    [
      "the worst over our own and a peer SFU",
      [own(Connected, "excellent"), peer(Connected, "good")],
      "good",
    ],
    [
      "a peer's Poor alone",
      [own(Connected, "excellent"), peer(Connected, "poor")],
      "poor",
    ],
    [
      "Lost over Poor",
      [own(Connected, "lost"), peer(Connected, "poor")],
      "lost",
    ],
    [
      "Lost over Poor, the other way round",
      [own(Connected, "poor"), peer(Connected, "lost")],
      "lost",
    ],
  ])("%s", (_, connections, expected) =>
    expect(combinedConnectionQuality(connections)).toBe(expected),
  );

  it.each<[string, BackendConnection[]]>([
    [
      "our own reconnecting",
      [own(Reconnecting, null), peer(Connected, "poor")],
    ],
    ["a peer reconnecting", [own(Connected, "poor"), peer(Reconnecting, null)]],
    [
      "a peer reconnecting, its last rating kept",
      [own(Connected, "good"), peer(Reconnecting, "lost")],
    ],
    ["our own disconnected", [own(Disconnected, "poor")]],
    ["a peer disconnected", [own(Connected, "poor"), peer(Disconnected, null)]],
    ["our own failed", [own(failed, null), peer(Connected, "lost")]],
    ["a peer failed", [own(Connected, "lost"), peer(failed, null)]],
  ])("is pending whatever the others say: %s", (_, connections) =>
    expect(combinedConnectionQuality(connections)).toBe("pending"),
  );

  it.each([Initialized, Preparing, Connecting])(
    "lets a peer still %s for the first time hide nothing",
    (state) =>
      expect(
        combinedConnectionQuality([own(Connected, "poor"), peer(state, null)]),
      ).toBe("poor"),
  );

  it("lets a connected peer that has not rated us yet hide nothing", () =>
    expect(
      combinedConnectionQuality([
        own(Connected, "poor"),
        peer(Connected, null),
      ]),
    ).toBe("poor"));
});

describe("describeCombinedConnectionQuality", () => {
  const isOwn = (c: BackendConnection): boolean => c.transport === ownSfu;

  it("names each SFU's rating, ours marked", () => {
    const connections = [own(Connected, "good"), peer(Connected, "poor")];
    expect(
      describeCombinedConnectionQuality(
        combinedConnectionQuality(connections),
        connections,
        isOwn,
      ),
    ).toBe(
      "own connection quality poor (own sfu-a.example.org: good; sfu-b.example.org: poor)",
    );
  });

  it("names an SFU by its url as it is, where that is not a url", () => {
    const connections = [
      { ...own(Connected, "good"), transport: { type: "livekit", url: "sfu" } },
    ];
    expect(describeCombinedConnectionQuality("good", connections, isOwn)).toBe(
      "own connection quality good (sfu: good)",
    );
  });

  it("names the connections that are down while pending", () => {
    const connections = [own(Connected, "good"), peer(Reconnecting, null)];
    expect(
      describeCombinedConnectionQuality(
        combinedConnectionQuality(connections),
        connections,
        isOwn,
      ),
    ).toBe("own connection quality pending (sfu-b.example.org reconnecting)");
  });
});

const ownSfu: Transport = {
  type: "livekit",
  livekit_service_url: "https://sfu-a.example.org/livekit/jwt",
};
const peerSfu: Transport = {
  type: "livekit",
  livekit_service_url: "https://sfu-b.example.org/livekit/jwt",
};

function own(
  state: BackendConnection["state"],
  quality: ConnectionQuality | null,
): BackendConnection {
  return {
    transport: ownSfu,
    serverName: "a.example.org",
    state,
    resolved: undefined,
    quality,
  };
}

function peer(
  state: BackendConnection["state"],
  quality: ConnectionQuality | null,
): BackendConnection {
  return {
    transport: peerSfu,
    serverName: "b.example.org",
    state,
    resolved: undefined,
    quality,
  };
}
