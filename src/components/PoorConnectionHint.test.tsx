/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type CombinedConnectionQuality } from "@element-hq/matrixrtc-sdk";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@vector-im/compound-web";
import { type ReactNode, useRef } from "react";
import { BehaviorSubject } from "rxjs";
import { expect, test } from "vitest";

import { constant } from "../state/Behavior";
import { type Layout } from "../state/layout-types";
import { useAnnouncement } from "../useAnnouncement";
import { testScope } from "../utils/test";
import { LowBandwidthIndicator } from "./LowBandwidthIndicator";
import { createLowBandwidthIndicatorViewModel } from "./LowBandwidthIndicatorViewModel";
import { PoorConnectionHint } from "./PoorConnectionHint";
import { createPoorConnectionHintViewModel } from "./PoorConnectionHintViewModel";

test("announces the pill when it appears", async () => {
  const { allConnectionsQuality$ } = renderHint();
  expect(liveRegionTexts()).toEqual([""]);

  act(() => allConnectionsQuality$.next("poor"));

  await screen.findByRole("button", { name: "Poor connection More info" });
  expect(liveRegionTexts()).toEqual([
    "Your connection is poor. Low bandwidth mode can improve the call.",
  ]);
});

test("the panel's button turns Low bandwidth mode on, and focus moves to its Cancel", async () => {
  const user = userEvent.setup();
  const { allConnectionsQuality$, lowBandwidth$ } = renderHint();
  act(() => allConnectionsQuality$.next("lost"));

  await user.click(
    await screen.findByRole("button", { name: "Poor connection More info" }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Low bandwidth mode" }),
  );

  expect(lowBandwidth$.value).toBe(true);
  expect(
    screen.queryByRole("button", { name: "Poor connection More info" }),
  ).toBeNull();
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Cancel Low bandwidth mode" }),
    ).toHaveFocus(),
  );
});

/** The pill and the Low bandwidth mode indicator, as the call view has them. */
function renderHint(): {
  allConnectionsQuality$: BehaviorSubject<CombinedConnectionQuality>;
  lowBandwidth$: BehaviorSubject<boolean>;
} {
  const allConnectionsQuality$ = new BehaviorSubject<CombinedConnectionQuality>(
    "good",
  );
  const lowBandwidth$ = new BehaviorSubject(false);
  const callVm = {
    allConnectionsQuality$,
    lowBandwidth$,
    setLowBandwidth: (enabled: boolean): void => lowBandwidth$.next(enabled),
    groupCall$: constant(true),
    layout$: constant({ type: "grid" } as Layout),
    edgeToEdge$: constant(false),
  };
  const hintVm = createPoorConnectionHintViewModel(
    testScope(),
    callVm,
    constant(true),
    { showControls: true },
  );
  const indicatorVm = createLowBandwidthIndicatorViewModel(
    testScope(),
    callVm,
    { showControls: true, platform: "desktop" },
  );

  function CallViewBottom(): ReactNode {
    const [liveRegion, announce] = useAnnouncement();
    const cancelRef = useRef<HTMLButtonElement>(null);
    return (
      <>
        {liveRegion}
        <LowBandwidthIndicator
          vm={indicatorVm}
          footerHeight={null}
          cancelRef={cancelRef}
        />
        <PoorConnectionHint
          vm={hintVm}
          footerHeight={null}
          announce={announce}
          focusAfterTurnOn={cancelRef}
        />
      </>
    );
  }

  render(
    <TooltipProvider>
      <CallViewBottom />
    </TooltipProvider>,
  );
  return { allConnectionsQuality$, lowBandwidth$ };
}

function liveRegionTexts(): string[] {
  return [...document.querySelectorAll('[aria-live="polite"]')].map((region) =>
    region.textContent.trim(),
  );
}
