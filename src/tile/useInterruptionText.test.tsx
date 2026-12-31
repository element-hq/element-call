/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { renderHook } from "@testing-library/react";
import { describe, expect, onTestFinished, test } from "vitest";

import { developerMode, showConnectionStats } from "../settings";
import { type CallReconnectingReason } from "../state/CallViewModel/reconnectingReason";
import { type RemoteMediaInterruption } from "../state/media/RemoteUserMediaViewModel";
import {
  useLocalInterruptionTooltip,
  useRemoteInterruptionLabel,
  useRemoteInterruptionTooltip,
} from "./useInterruptionText";

const transportUrl = "https://lk.example.org";
const transport = { type: "livekit", livekit_service_url: transportUrl };

describe("useLocalInterruptionTooltip", () => {
  test("has nothing to say while nothing is down", () => {
    expect(local(null)).toBeUndefined();
  });

  test.each<CallReconnectingReason>(["sync", "membership", "probablyLeft"])(
    "blames the homeserver for %s",
    (reason) => {
      expect(local(reason)).toBe(
        "Lost connection to the homeserver. Reconnecting…",
      );
    },
  );

  test("blames the media server when our media connection dropped", () => {
    expect(local("livekit")).toBe(
      "Lost connection to the media server. Reconnecting…",
    );
  });

  test.each([
    ["developer mode", developerMode],
    ["connection stats", showConnectionStats],
  ])("adds the reason and the transport with %s on", (_name, setting) => {
    enable(setting);
    expect(local("sync")).toBe(
      `Lost connection to the homeserver. Reconnecting… (sync, ${transportUrl})`,
    );
  });
});

describe("useRemoteInterruptionTooltip", () => {
  test("has nothing to say while their media flows", () => {
    expect(remote(null)).toBeUndefined();
  });

  test.each<[RemoteMediaInterruption, string]>([
    [{ kind: "not-arrived" }, "Waiting for Bob's audio and video…"],
    [{ kind: "reconnecting" }, "Reconnecting to Bob's media server…"],
    [
      { kind: "failed", error: new Error("unreachable") },
      "Could not connect to Bob's media server.",
    ],
  ])("says what interrupts their media: %o", (interruption, tooltip) => {
    expect(remote(interruption)).toBe(tooltip);
  });

  test("adds the error, the identity and the transport in developer mode", () => {
    enable(developerMode);
    expect(remote({ kind: "failed", error: new Error("unreachable") })).toBe(
      `Could not connect to Bob's media server. (unreachable, bob-identity, ${transportUrl})`,
    );
    expect(remote({ kind: "reconnecting" })).toBe(
      `Reconnecting to Bob's media server… (bob-identity, ${transportUrl})`,
    );
  });
});

describe("useRemoteInterruptionLabel", () => {
  test.each<[RemoteMediaInterruption | null, string | undefined]>([
    [null, undefined],
    [{ kind: "not-arrived" }, "Connecting…"],
    [{ kind: "reconnecting" }, "Reconnecting…"],
    [{ kind: "failed", error: new Error("unreachable") }, "Connection failed"],
  ])("names the state their media is in: %o", (interruption, label) => {
    expect(
      renderHook(() => useRemoteInterruptionLabel(interruption)).result.current,
    ).toBe(label);
  });
});

function local(reason: CallReconnectingReason | null): string | undefined {
  return renderHook(() => useLocalInterruptionTooltip(reason, transport)).result
    .current;
}

function remote(
  interruption: RemoteMediaInterruption | null,
): string | undefined {
  return renderHook(() =>
    useRemoteInterruptionTooltip(interruption, {
      displayName: "Bob",
      rtcBackendIdentity: "bob-identity",
      transport,
    }),
  ).result.current;
}

function enable(setting: typeof developerMode): void {
  setting.setValue(true);
  onTestFinished(() => setting.setValue(false));
}
