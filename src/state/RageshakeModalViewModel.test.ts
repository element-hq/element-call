/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { of, Subject } from "rxjs";
import { afterEach, expect, test, vi } from "vitest";

import { type ClientRageshakeParts } from "../rageshake/collect";
import { testScope, withTestScheduler } from "../utils/test";
import { createRageshakeModalViewModel } from "./RageshakeModalViewModel";

const copy = vi.hoisted(() => vi.fn());
vi.mock("copy-to-clipboard", () => ({ default: copy }));

const downloadRageshake = vi.hoisted(() => vi.fn());
vi.mock("../rageshake/download.ts", () => ({ downloadRageshake }));

const yesNo = {
  y: true,
  n: false,
};

afterEach(() => {
  vi.restoreAllMocks();
});

test("rageshake modal copies version", () => {
  withTestScheduler(({ scope, hot, schedule, expectObservable }) => {
    const showMarbles = "-x";
    const copyMarbles = "--x";
    // Modal should close upon copy
    const openMarbles = "nyn";

    const vm = createRageshakeModalViewModel({
      scope,
      show$: hot(showMarbles),
      roomId: "!room:example.org",
      client: {} as unknown as ClientRageshakeParts,
    });
    const copy$ = new Subject<string>();
    copy.mockImplementation((text) => copy$.next(text));

    schedule(copyMarbles, { x: () => vm.copyVersion() });
    expectObservable(vm.open$).toBe(openMarbles, yesNo);
    expectObservable(copy$).toBe(copyMarbles, { x: "dev" });
  });
});

test("rageshake modal downloads logs", async () => {
  const vm = createRageshakeModalViewModel({
    scope: testScope(),
    show$: of(),
    roomId: "!room:example.org",
    client: {} as unknown as ClientRageshakeParts,
  });
  expect(vm.downloadLogs$.value).toEqual({
    state: "ready",
    download: expect.any(Function),
  });

  // The first download attempt aborts with an error
  const download1 = Promise.withResolvers<void>();
  const error = new Error("Failed to download");
  downloadRageshake.mockReturnValue(download1.promise);
  (
    vm.downloadLogs$.value as typeof vm.downloadLogs$.value & { state: "ready" }
  ).download();
  expect(downloadRageshake).toHaveBeenCalled();
  expect(vm.downloadLogs$.value).toEqual({ state: "downloading" });
  download1.reject(error);
  await vi.waitFor(() => {
    expect(vm.downloadLogs$.value).toEqual({
      state: "ready",
      download: expect.any(Function),
      error,
    });
  });

  // The second download attempt succeeds
  const download2 = Promise.withResolvers<void>();
  downloadRageshake.mockReturnValue(download2.promise);
  (
    vm.downloadLogs$.value as typeof vm.downloadLogs$.value & { state: "ready" }
  ).download();
  expect(downloadRageshake).toHaveBeenCalled();
  expect(vm.downloadLogs$.value).toEqual({ state: "downloading" });
  download2.resolve();
  await vi.waitFor(() => {
    expect(vm.downloadLogs$.value).toEqual({
      state: "ready",
      download: expect.any(Function),
    });
  });
});
