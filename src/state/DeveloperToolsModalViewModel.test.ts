/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type BackendConnection,
  constant,
  MediaConnectionState,
} from "@element-hq/matrixrtc-sdk";
import { of } from "rxjs";
import { expect, test } from "vitest";

import { exampleTransport, testScope } from "../utils/test";
import {
  createDeveloperToolsModalViewModel$,
  type DeveloperToolsClientParts,
} from "./DeveloperToolsModalViewModel";

test("no developer tools modal if developer mode is disabled", () => {
  expect(
    createDeveloperToolsModalViewModel$({
      scope: testScope(),
      show$: of(),
      client: {} as unknown as DeveloperToolsClientParts,
      inCall: undefined,
      developerMode$: constant(false),
    }).value,
  ).toBe(undefined);
});

test("developer tools modal works outside a call", () => {
  const vm = createDeveloperToolsModalViewModel$({
    scope: testScope(),
    show$: of(),
    client: {} as unknown as DeveloperToolsClientParts,
    inCall: undefined,
    developerMode$: constant(true),
  }).value!;

  expect(vm.roomId).toBe(undefined);
  expect(vm.mediaConnections$.value).toBe(undefined);
  expect(vm.keyRotation$.value).toBe(undefined);
});

test("developer tools modal shows extra debug info in a call", () => {
  const connectionA: BackendConnection = {
    transport: exampleTransport,
    serverName: "alice.dev",
    state: MediaConnectionState.Connected,
    resolved: undefined,
    quality: null,
  };
  const connectionB: BackendConnection = {
    transport: exampleTransport,
    serverName: "bob.dev",
    state: MediaConnectionState.Reconnecting,
    resolved: undefined,
    quality: null,
  };
  const vm = createDeveloperToolsModalViewModel$({
    scope: testScope(),
    show$: of(),
    client: {} as unknown as DeveloperToolsClientParts,
    inCall: {
      roomId: "!room:example.org",
      mediaConnections$: constant([connectionA, connectionB]),
      localConnection$: constant(connectionA),
      keyRotationSuppressed$: constant(false),
      participantCount$: constant(2),
    },
    developerMode$: constant(true),
  }).value!;

  expect(vm.roomId).toBe("!room:example.org");
  expect(vm.mediaConnections$.value).toEqual([
    { connection: connectionA, local: true },
    { connection: connectionB, local: false },
  ]);
  expect(vm.keyRotation$.value).toEqual({
    suppressed: false,
    participantCount: 2,
  });
});
