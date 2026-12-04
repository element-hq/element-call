/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, expect, test, vi } from "vitest";

import { testScope } from "./utils/test";

const createStandaloneClientSession$ = vi.hoisted(() => vi.fn());
vi.mock("./state/StandaloneClientSession", () => ({
  createStandaloneClientSession$,
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  createStandaloneClientSession$.mockReset();
});

test("the app restores its own session", async () => {
  vi.stubEnv("VITE_PACKAGE", "full");
  const { loadStandaloneClientSession } = await import("./App");
  const scope = testScope();
  const session = {};
  createStandaloneClientSession$.mockReturnValue(session);

  await expect(loadStandaloneClientSession!(scope)).resolves.toBe(session);
  expect(createStandaloneClientSession$).toHaveBeenCalledWith(scope);
});

test("the embedded package has no session of its own", async () => {
  vi.stubEnv("VITE_PACKAGE", "embedded");
  const { loadStandaloneClientSession } = await import("./App");

  expect(loadStandaloneClientSession).toBeUndefined();
});
