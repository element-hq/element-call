/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/lib/logger";
import { BehaviorSubject } from "rxjs";
import { describe, expect, it, vi } from "vitest";

import { testScope } from "../utils/test";
import { constant } from "./Behavior";
import { followMuteState } from "./localMediaControls";

describe("followMuteState", () => {
  it("switches the device off when it becomes denied", () => {
    const { denied$, setEnabled } = setup();
    expect(setEnabled).not.toHaveBeenCalled();

    denied$.next(true);
    expect(setEnabled).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("leaves the switch alone when the device is allowed again", () => {
    const { denied$, setEnabled } = setup();
    denied$.next(true);
    setEnabled.mockClear();

    denied$.next(false);
    expect(setEnabled).not.toHaveBeenCalled();
  });
});

/** Follows a switch that is on, for a device the app may use. */
function setup(): {
  denied$: BehaviorSubject<boolean>;
  setEnabled: ReturnType<typeof vi.fn<(enabled: boolean) => void>>;
} {
  const denied$ = new BehaviorSubject(false);
  const setEnabled = vi.fn<(enabled: boolean) => void>();
  followMuteState(
    testScope(),
    {
      setHandler: vi.fn(),
      unsetHandler: vi.fn(),
      enabled$: constant(true),
      setEnabled$: constant(setEnabled),
    },
    constant(undefined),
    { publish: async () => Promise.resolve() },
    { denied$ },
    "microphone",
    logger,
  );
  return { denied$, setEnabled };
}
