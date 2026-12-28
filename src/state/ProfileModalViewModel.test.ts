/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type User } from "matrix-js-sdk";
import { of } from "rxjs";
import { expect, test, vi } from "vitest";

import { testScope, withTestScheduler } from "../utils/test";
import { createProfileModalViewModel } from "./ProfileModalViewModel";

const yesNo = {
  y: true,
  n: false,
};

const client = {
  getUserId: () => "@alice:example.org",
  getUser: () =>
    ({
      rawDisplayName: "Alice",
      avatarUrl: undefined,
      on: vi.fn(),
      off: vi.fn(),
    }) satisfies Partial<User> as Partial<User> as User,
  setDisplayName: vi.fn().mockResolvedValue(undefined),
  setAvatarUrl: vi.fn().mockResolvedValue(undefined),
  uploadContent: vi.fn().mockResolvedValue(undefined),
};

test("no profile modal if host does not support profile changes", () => {
  expect(
    createProfileModalViewModel({
      scope: testScope(),
      show$: of(),
      client,
      hostBridge: { supportsProfileChanges: false },
    }),
  ).toBe(undefined);
});

test("profile modal shows and dismisses", () => {
  withTestScheduler(({ scope, hot, schedule, expectObservable }) => {
    const showMarbles = "   -x";
    const dismissMarbles = "--x";
    const openMarbles = "   nyn";

    const vm = createProfileModalViewModel({
      scope,
      show$: hot(showMarbles),
      client,
      hostBridge: { supportsProfileChanges: true },
    })!;

    schedule(dismissMarbles, { x: () => vm.dismiss() });
    expectObservable(vm.open$).toBe(openMarbles, yesNo);
  });
});
