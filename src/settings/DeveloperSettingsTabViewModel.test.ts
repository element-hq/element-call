/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it, vi } from "vitest";
import { BehaviorSubject } from "rxjs";

import { testScope } from "../utils/test";
import { type CallViewModel } from "../state/CallViewModel/CallViewModel";
import {
  createDeveloperSettingsTabViewModel,
  outOfCallDeveloperSettingsTabViewModel,
} from "./DeveloperSettingsTabViewModel";

describe("createDeveloperSettingsTabViewModel", () => {
  it("projects the key rotation state of the call", () => {
    const keyRotationSuppressed$ = new BehaviorSubject(false);
    const participantCount$ = new BehaviorSubject(5);
    const vm = createDeveloperSettingsTabViewModel(testScope(), {
      keyRotationSuppressed$,
      participantCount$,
      lowBandwidth$: new BehaviorSubject(false),
    } as unknown as CallViewModel);

    expect(vm.keyRotation$.value).toEqual({
      suppressed: false,
      participantCount: 5,
    });

    participantCount$.next(50);
    keyRotationSuppressed$.next(true);

    expect(vm.keyRotation$.value).toEqual({
      suppressed: true,
      participantCount: 50,
    });
  });

  it("projects the call's Low bandwidth mode, and turns it on and off", () => {
    const lowBandwidth$ = new BehaviorSubject(false);
    const setLowBandwidth = vi.fn();
    const vm = createDeveloperSettingsTabViewModel(testScope(), {
      keyRotationSuppressed$: new BehaviorSubject(false),
      participantCount$: new BehaviorSubject(1),
      lowBandwidth$,
      setLowBandwidth,
    } as unknown as CallViewModel);

    expect(vm.lowBandwidthMode$.value?.enabled).toBe(false);
    lowBandwidth$.next(true);
    expect(vm.lowBandwidthMode$.value?.enabled).toBe(true);

    vm.lowBandwidthMode$.value?.setEnabled(false);
    expect(setLowBandwidth).toHaveBeenCalledWith(false);
  });
});

describe("outOfCallDeveloperSettingsTabViewModel", () => {
  it("has no key rotation state", () => {
    expect(outOfCallDeveloperSettingsTabViewModel.keyRotation$.value).toBe(
      null,
    );
  });

  it("has no Low bandwidth mode switch", () => {
    expect(outOfCallDeveloperSettingsTabViewModel.lowBandwidthMode$.value).toBe(
      null,
    );
  });
});
