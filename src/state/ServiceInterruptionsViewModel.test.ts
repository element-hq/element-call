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
import { test, expect } from "vitest";

import { exampleTransport, testScope, withTestScheduler } from "../utils/test";
import { createServiceInterruptionsViewModel$ } from "./ServiceInterruptionsViewModel";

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
  state: MediaConnectionState.Connected,
  resolved: undefined,
  quality: null,
};

test("no service interruptions while connections are still initialising", () => {
  expect(
    createServiceInterruptionsViewModel$({
      scope: testScope(),
      participationState$: constant({ kind: "waitingForTransport" }),
      localConnection$: constant(undefined),
      remoteMembers$: constant([]),
    }).value,
  ).toEqual(undefined);
});

test("no service interruptions when everything is connected", () => {
  expect(
    createServiceInterruptionsViewModel$({
      scope: testScope(),
      participationState$: constant({ kind: "connected" }),
      localConnection$: constant(connectionA),
      remoteMembers$: constant([{ mediaConnection$: constant(connectionB) }]),
    }).value,
  ).toEqual(undefined);
});

test("service interruptions when homeserver connection is down", () => {
  expect(
    createServiceInterruptionsViewModel$({
      scope: testScope(),
      participationState$: constant({ kind: "reconnecting", reason: "sync" }),
      localConnection$: constant(connectionA),
      remoteMembers$: constant([{ mediaConnection$: constant(connectionB) }]),
    }).value!.unavailable$.value,
  ).toEqual([
    { name: "encryption-keys" },
    { name: "reactions" },
    { name: "local-media", severity: "warn" },
  ]);
});

test("service interruptions when local media connection is down", () => {
  expect(
    createServiceInterruptionsViewModel$({
      scope: testScope(),
      participationState$: constant({ kind: "connected" }),
      localConnection$: constant({
        ...connectionA,
        state: MediaConnectionState.Reconnecting,
      }),
      remoteMembers$: constant([{ mediaConnection$: constant(connectionB) }]),
    }).value!.unavailable$.value,
  ).toEqual([
    { name: "screen-sharing" },
    { name: "local-media", severity: "critical" },
  ]);
});

test("service interruptions when remote media connection is down", () => {
  expect(
    createServiceInterruptionsViewModel$({
      scope: testScope(),
      participationState$: constant({ kind: "connected" }),
      localConnection$: constant(connectionA),
      remoteMembers$: constant([
        {
          mediaConnection$: constant({
            ...connectionB,
            state: MediaConnectionState.Reconnecting,
          }),
        },
      ]),
    }).value!.unavailable$.value,
  ).toEqual([{ name: "remote-media", count: 1 }]);
});

test("service interruptions when everything is down at once", () => {
  expect(
    createServiceInterruptionsViewModel$({
      scope: testScope(),
      participationState$: constant({ kind: "reconnecting", reason: "sync" }),
      localConnection$: constant({
        ...connectionA,
        state: MediaConnectionState.Reconnecting,
      }),
      remoteMembers$: constant([
        {
          mediaConnection$: constant({
            ...connectionB,
            state: MediaConnectionState.Reconnecting,
          }),
        },
      ]),
    }).value!.unavailable$.value,
  ).toEqual([
    { name: "encryption-keys" },
    { name: "reactions" },
    { name: "screen-sharing" },
    { name: "local-media", severity: "critical" },
    { name: "remote-media", count: 1 },
  ]);
});

test("service interruptions always stay visible for at least a few seconds", () => {
  withTestScheduler(({ scope, behavior, expectObservable }) => {
    const participationConnectedMarbles = "n-y";
    const localMediaConnectedMarbles = "   yn-y";
    const remoteMediaConnectedMarbles =
      "                                    y-n-y 4995ms --n 6000ms y-n 3000ms yn 3000ms y";
    const serviceInterruptionsShownMarbles =
      "                                    y---- 4995ms n-y 6000ms n-y 3000ms -- 3000ms n";

    const vm$ = createServiceInterruptionsViewModel$({
      scope,
      participationState$: behavior(participationConnectedMarbles, {
        y: { kind: "connected" },
        n: { kind: "reconnecting", reason: "sync" },
      }),
      localConnection$: behavior(localMediaConnectedMarbles, {
        y: connectionA,
        n: { ...connectionA, state: MediaConnectionState.Reconnecting },
      }),
      remoteMembers$: constant([
        {
          mediaConnection$: behavior(remoteMediaConnectedMarbles, {
            y: connectionB,
            n: { ...connectionB, state: MediaConnectionState.Reconnecting },
          }),
        },
      ]),
    });

    expectObservable(vm$).toBe(serviceInterruptionsShownMarbles, {
      y: expect.any(Object),
      n: undefined,
    });
  });
});
