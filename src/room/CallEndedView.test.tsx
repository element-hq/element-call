/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PosthogAnalytics } from "../analytics/PosthogAnalytics";
import { LeaveToHomeProvider } from "../LeaveToHomeContext";
import { type ProfileClientParts } from "../profile/useProfile";
import { CallEndedView } from "./CallEndedView";

const client = {
  getUserId: () => "@alice:example.org",
  getUser: () => ({
    rawDisplayName: "Alice",
    on: vi.fn(),
    removeListener: vi.fn(),
  }),
} as unknown as ProfileClientParts;

describe("CallEndedView", () => {
  const trackSurvey = vi.spyOn(
    PosthogAnalytics.instance.eventQualitySurvey,
    "track",
  );

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(PosthogAnalytics.instance, "isEnabled").mockReturnValue(true);
    trackSurvey.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("submits the survey, thanks the user and leaves to the home screen", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const leaveToHome = vi.fn();
    renderView({ leaveToHome });

    await user.click(screen.getByRole("radio", { name: "4 stars" }));
    await user.type(
      screen.getByRole("textbox", { name: "Your feedback" }),
      "The video froze",
    );
    await user.click(screen.getByRole("button", { name: "Submit" }));

    expect(trackSurvey).toHaveBeenCalledExactlyOnceWith(
      "call-id",
      "The video froze",
      4,
    );
    expect(screen.getByRole("button", { name: "Submitting…" })).toBeVisible();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText("Thanks for your feedback!")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Submitting…" })).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(leaveToHome).toHaveBeenCalledOnce();
  });

  it("invites a guest to create an account once the survey is submitted", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderView({ isPasswordlessUser: true });

    await user.click(screen.getByRole("radio", { name: "5 stars" }));
    await user.click(screen.getByRole("button", { name: "Submit" }));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getByRole("link", { name: "Create account" })).toBeVisible();
  });

  it("does not submit the survey without a rating", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderView();

    await user.click(screen.getByRole("button", { name: "Submit" }));

    expect(trackSurvey).not.toHaveBeenCalled();
  });
});

function renderView({
  isPasswordlessUser = false,
  leaveToHome = vi.fn(),
}: { isPasswordlessUser?: boolean; leaveToHome?: () => void } = {}): void {
  render(
    <MemoryRouter>
      <LeaveToHomeProvider value={leaveToHome}>
        <CallEndedView
          client={client}
          isPasswordlessUser={isPasswordlessUser}
          hideHeader={false}
          confineToRoom={false}
          endedCallId="call-id"
        />
      </LeaveToHomeProvider>
    </MemoryRouter>,
  );
}
