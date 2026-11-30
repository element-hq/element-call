/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";
import { BehaviorSubject } from "rxjs";

import { testScope } from "../utils/test";
import { createLowBandwidthMode } from "../state/LowBandwidthMode";
import { type CallViewModel } from "../state/CallViewModel/CallViewModel";
import {
  createDeveloperSettingsTabViewModel,
  outOfCallDeveloperSettingsTabViewModel,
} from "./DeveloperSettingsTabViewModel";

describe("createDeveloperSettingsTabViewModel", () => {
  it("projects the key rotation state of the call", () => {
    const keyRotationSuppressed$ = new BehaviorSubject(false);
    const participantCount$ = new BehaviorSubject(5);
    const vm = createDeveloperSettingsTabViewModel(
      testScope(),
      { keyRotationSuppressed$, participantCount$ } as unknown as CallViewModel,
      createLowBandwidthMode(testScope()),
    );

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

  it("has a switch reflecting the call's low bandwidth mode", () => {
    const mode = createLowBandwidthMode(testScope());
    const vm = createDeveloperSettingsTabViewModel(
      testScope(),
      {
        keyRotationSuppressed$: new BehaviorSubject(false),
        participantCount$: new BehaviorSubject(1),
      } as unknown as CallViewModel,
      mode,
    );
    expect(vm.lowBandwidthMode$.value?.enabled).toBe(false);

    vm.lowBandwidthMode$.value!.setEnabled(true);
    expect(mode.enabled$.value).toBe(true);
    expect(vm.lowBandwidthMode$.value?.enabled).toBe(true);

    mode.setEnabled(false);
    expect(vm.lowBandwidthMode$.value?.enabled).toBe(false);
  });
});

describe("outOfCallDeveloperSettingsTabViewModel", () => {
  it("has no low bandwidth mode switch", () => {
    expect(outOfCallDeveloperSettingsTabViewModel.lowBandwidthMode$.value).toBe(
      null,
    );
  });

  it("has no key rotation state", () => {
    expect(outOfCallDeveloperSettingsTabViewModel.keyRotation$.value).toBe(
      null,
    );
  });
});
