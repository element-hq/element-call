/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PosthogAnalytics } from "../analytics/PosthogAnalytics";
import { FeedbackSettingsTab } from "./FeedbackSettingsTab";
import { optInAnalytics } from "./settings";

const rageshake = vi.hoisted(() => ({
  submitRageshake: vi.fn(async (_options: { rageshakeRequestId: string }) =>
    Promise.resolve(),
  ),
  sendRageshakeRequest: vi.fn(),
  sending: false,
  sent: false,
  error: undefined as Error | undefined,
  available: true,
}));
vi.mock("./submit-rageshake", () => ({
  useSubmitRageshake: (): typeof rageshake => rageshake,
  useRageshakeRequest: (): typeof rageshake.sendRageshakeRequest =>
    rageshake.sendRageshakeRequest,
}));

describe("FeedbackSettingsTab", () => {
  beforeEach(() => {
    rageshake.submitRageshake.mockClear();
    rageshake.sendRageshakeRequest.mockClear();
    rageshake.sending = false;
    rageshake.sent = false;
    rageshake.error = undefined;
    rageshake.available = true;
  });
  afterEach(() => {
    optInAnalytics.setValue(null);
    vi.restoreAllMocks();
  });

  it("submits the feedback with logs and asks the room for theirs", async () => {
    const user = userEvent.setup();
    render(<FeedbackSettingsTab roomId="!room:example.org" />);

    await user.type(
      screen.getByRole("textbox", { name: "Your feedback" }),
      "The video froze",
    );
    await user.click(screen.getByRole("button", { name: "Submit" }));

    expect(rageshake.submitRageshake).toHaveBeenCalledExactlyOnceWith({
      description: "The video froze",
      sendLogs: true,
      rageshakeRequestId: expect.any(String),
      roomId: "!room:example.org",
    });
    expect(rageshake.sendRageshakeRequest).toHaveBeenCalledExactlyOnceWith(
      "!room:example.org",
      rageshake.submitRageshake.mock.calls[0][0].rageshakeRequestId,
    );
  });

  it("leaves the logs out when asked to", async () => {
    const user = userEvent.setup();
    render(<FeedbackSettingsTab roomId="!room:example.org" />);

    await user.click(
      screen.getByRole("checkbox", { name: "Include debug logs" }),
    );
    await user.click(screen.getByRole("button", { name: "Submit" }));

    expect(rageshake.submitRageshake).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: "", sendLogs: false }),
    );
    expect(rageshake.sendRageshakeRequest).not.toHaveBeenCalled();
  });

  it("disables the form while sending", () => {
    rageshake.sending = true;
    render(<FeedbackSettingsTab />);

    expect(
      screen.getByRole("textbox", { name: "Your feedback" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Submitting…" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("shows why sending failed", () => {
    rageshake.error = new Error("The server is on fire");
    render(<FeedbackSettingsTab />);

    expect(screen.getByText("The server is on fire")).toBeVisible();
  });

  it("thanks the user in place of the submit button once sent", () => {
    rageshake.sent = true;
    render(<FeedbackSettingsTab />);

    expect(
      screen.getByText("Thanks, we received your feedback!"),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Submit" })).toBeNull();
  });

  it("offers no feedback form where there is nowhere to send it", () => {
    rageshake.available = false;
    render(<FeedbackSettingsTab />);

    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("opts in and out of analytics", async () => {
    vi.spyOn(PosthogAnalytics.instance, "isEnabled").mockReturnValue(true);
    const user = userEvent.setup();
    render(<FeedbackSettingsTab />);
    const analytics = screen.getByRole("checkbox", { name: "Analytics" });

    await user.click(analytics);
    expect(optInAnalytics.getValue()).toBe(true);

    await user.click(analytics);
    expect(optInAnalytics.getValue()).toBe(false);
  });
});
