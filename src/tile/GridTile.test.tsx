/*
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { act, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@vector-im/compound-web";
import { RTC_CALL_INTENT_AUDIO } from "matrix-js-sdk/lib/matrixrtc";
import { BehaviorSubject } from "rxjs";
import { test, expect, vi } from "vitest";
import { axe } from "vitest-axe";

import { ReactionsSenderProvider } from "../reactions/useReactionsSender";
import { constant } from "../state/Behavior";
import type { CallViewModel } from "../state/CallViewModel/CallViewModel";
import { type CallReconnectingReason } from "../state/CallViewModel/reconnectingReason";
import {
  createRingingMedia,
  type RingingMediaViewModel,
} from "../state/media/RingingMediaViewModel";
import { GridTileViewModel } from "../state/TileViewModel";
import {
  mockRtcMembership,
  mockRemoteMedia,
  mockLocalMedia,
  mockMediaDevices,
  type MockTracks,
} from "../utils/test";
import { GridTile } from "./GridTile";

global.IntersectionObserver = class MockIntersectionObserver {
  public observe(): void {}
  public unobserve(): void {}
  public disconnect(): void {}
} as unknown as typeof IntersectionObserver;

const fakeRoom = { roomId: "!room:example.org" };
const fakeClient = {
  getUserId: () => null,
  getDeviceId: () => null,
  sendEvent: vi.fn(),
  redactEvent: vi.fn(),
};

const callVm = {
  reactions$: constant({}),
  handsRaised$: constant({}),
  localMember$: constant(null),
} as Partial<CallViewModel> as CallViewModel;

test("GridTile displays remote media", async () => {
  const vm = mockRemoteMedia(
    mockRtcMembership("@alice:example.org", "AAAA"),
    {
      rawDisplayName: "Alice",
      getMxcAvatarUrl: () => "mxc://adfsg",
    },
    [],
  );

  const { container } = render(
    <ReactionsSenderProvider vm={callVm} room={fakeRoom} client={fakeClient}>
      <GridTile
        vm={new GridTileViewModel(constant(vm))}
        onOpenProfile={() => {}}
        targetWidth={300}
        targetHeight={200}
        showSpeakingIndicators
        showNameTags
        showRingingStatus
        showOutline
        focusable
      />
    </ReactionsSenderProvider>,
  );
  expect(await axe(container)).toHaveNoViolations();
  // Name should be visible
  screen.getByText("Alice");
});

test("GridTile displays local media", async () => {
  const vm = mockLocalMedia(
    mockRtcMembership("@alice:example.org", "AAAA"),
    {
      rawDisplayName: "Alice",
      getMxcAvatarUrl: () => "mxc://adfsg",
    },
    [],
    mockMediaDevices({}),
  );

  const { container } = render(
    <ReactionsSenderProvider vm={callVm} room={fakeRoom} client={fakeClient}>
      <GridTile
        vm={new GridTileViewModel(constant(vm))}
        onOpenProfile={() => {}}
        targetWidth={300}
        targetHeight={200}
        showSpeakingIndicators
        showNameTags
        showRingingStatus
        showOutline
        focusable
      />
    </ReactionsSenderProvider>,
  );
  expect(await axe(container)).toHaveNoViolations();
  // Name should be visible
  screen.getByText("Alice");
});

test("GridTile shows a spinner on the local tile while reconnecting", () => {
  const reconnectingReason$ =
    new BehaviorSubject<CallReconnectingReason | null>(null);
  const vm = mockLocalMedia(
    mockRtcMembership("@alice:example.org", "AAAA"),
    { rawDisplayName: "Alice" },
    [],
    mockMediaDevices({}),
    reconnectingReason$,
  );

  render(
    <ReactionsSenderProvider vm={callVm} room={fakeRoom} client={fakeClient}>
      <GridTile
        vm={new GridTileViewModel(constant(vm))}
        onOpenProfile={() => {}}
        targetWidth={300}
        targetHeight={200}
        showSpeakingIndicators
        showNameTags
        showRingingStatus
        showOutline
        focusable
      />
    </ReactionsSenderProvider>,
    { wrapper: TooltipProvider },
  );
  expect(screen.queryByRole("img", { name: "Reconnecting…" })).toBe(null);
  act(() => reconnectingReason$.next("sync"));
  expect(screen.getByRole("img", { name: "Reconnecting…" })).toBeVisible();
  act(() => reconnectingReason$.next(null));
  expect(screen.queryByRole("img", { name: "Reconnecting…" })).toBe(null);
});

test("GridTile shows a spinner on a remote tile until its media arrives", () => {
  const tracks$ = new BehaviorSubject<MockTracks>(null);
  const vm = mockRemoteMedia(
    mockRtcMembership("@bob:example.org", "BBBB"),
    { rawDisplayName: "Bob" },
    tracks$,
  );

  render(
    <ReactionsSenderProvider vm={callVm} room={fakeRoom} client={fakeClient}>
      <GridTile
        vm={new GridTileViewModel(constant(vm))}
        onOpenProfile={() => {}}
        targetWidth={300}
        targetHeight={200}
        showSpeakingIndicators
        showNameTags
        showRingingStatus
        showOutline
        focusable
      />
    </ReactionsSenderProvider>,
    { wrapper: TooltipProvider },
  );
  expect(screen.getByRole("img", { name: "Connecting…" })).toBeVisible();
  act(() => tracks$.next([]));
  expect(screen.queryByTestId("interruption_spinner")).toBe(null);
});

test("GridTile displays ringing media", async () => {
  const pickupState$ = new BehaviorSubject<
    RingingMediaViewModel["pickupState$"]["value"]
  >("ringing");
  const vm = createRingingMedia({
    pickupState$,
    id: "test",
    intent: RTC_CALL_INTENT_AUDIO,
    userId: "@alice:example.org",
    displayName$: constant("Alice"),
    mxcAvatarUrl$: constant(undefined),
  });

  const { container } = render(
    <ReactionsSenderProvider vm={callVm} room={fakeRoom} client={fakeClient}>
      <GridTile
        vm={new GridTileViewModel(constant(vm))}
        onOpenProfile={() => {}}
        targetWidth={300}
        targetHeight={200}
        showSpeakingIndicators
        showNameTags
        showRingingStatus
        showOutline
        focusable
      />
    </ReactionsSenderProvider>,
  );
  expect(await axe(container)).toHaveNoViolations();
  // Name and status should be visible
  screen.getByText("Alice");
  screen.getByText("Calling…");

  // Alice declines the call
  act(() => pickupState$.next("decline"));
  screen.getByText("Call ended");
});
