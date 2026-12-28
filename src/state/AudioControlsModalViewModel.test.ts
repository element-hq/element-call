/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { constant } from "@element-hq/matrixrtc-sdk";
import { Subject } from "rxjs";
import { test, expect, vi, afterEach } from "vitest";

import { testScope, withTestScheduler } from "../utils/test";
import {
  type AudioControlsModalViewModel,
  createAudioControlsModalViewModel$,
} from "./AudioControlsModalViewModel";

const getUrlParams = vi.hoisted(() => vi.fn(() => ({})));
vi.mock("../UrlParams", () => ({ getUrlParams }));

const yesNo = {
  y: true,
  n: false,
};

afterEach(() => {
  vi.restoreAllMocks();
});

test("audio controls modal shows and dismisses", () => {
  withTestScheduler(({ scope, hot, schedule, expectObservable }) => {
    const showMarbles = "   -x";
    const dismissMarbles = "--x";
    const openMarbles = "   nyn";

    const vm = createAudioControlsModalViewModel$({
      scope,
      show$: hot(showMarbles),
      controlledAudioDevices: false,
      iosDeviceMenu$: constant(false),
    }).value as AudioControlsModalViewModel & { type: "modal" };

    schedule(dismissMarbles, {
      x: () =>
        (vm as AudioControlsModalViewModel & { type: "modal" }).dismiss(),
    });
    expectObservable(vm.open$).toBe(openMarbles, yesNo);
  });
});

test("audio controls modal delegates to the native picker on iOS", () => {
  const show$ = new Subject<void>();
  getUrlParams.mockReturnValue({ controlledAudioDevices: true });
  const vm = createAudioControlsModalViewModel$({
    scope: testScope(),
    show$,
    controlledAudioDevices: true,
    iosDeviceMenu$: constant(true),
  }).value;
  expect(vm).toEqual({ type: "native_picker" });

  window.controls.showNativeAudioDevicePicker = vi.fn();
  show$.next();
  expect(window.controls.showNativeAudioDevicePicker).toHaveBeenCalled();
});
