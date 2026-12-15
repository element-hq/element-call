/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { translatedError } from "../TranslatedError";
import { i18n } from "../utils/i18n";
import { RageshakeRequestModal } from "./RageshakeRequestModal";

const rageshake = vi.hoisted(() => ({
  submitRageshake: vi.fn(async () => Promise.resolve()),
  sending: false,
  sent: false,
  error: undefined as Error | undefined,
  available: true,
}));
vi.mock("../settings/submit-rageshake", () => ({
  useSubmitRageshake: (): typeof rageshake => rageshake,
}));

describe("RageshakeRequestModal", () => {
  beforeEach(() => {
    rageshake.submitRageshake.mockClear();
    rageshake.sending = false;
    rageshake.sent = false;
    rageshake.error = undefined;
  });

  it("sends the logs for the request when submitted", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByRole("button", { name: "Send debug logs" }));

    expect(rageshake.submitRageshake).toHaveBeenCalledExactlyOnceWith({
      sendLogs: true,
      rageshakeRequestId: "request-id",
      roomId: "!room:example.org",
    });
  });

  it("disables the button while sending", () => {
    rageshake.sending = true;
    renderModal();

    expect(
      screen.getByRole("button", { name: "Sending debug logs…" }),
    ).toHaveAttribute("aria-disabled", "true");
  });

  it("shows why sending failed", () => {
    rageshake.error = new Error("The server is on fire");
    renderModal();

    expect(screen.getByText("The server is on fire")).toBeVisible();
  });

  it("dismisses itself once the logs are sent", () => {
    rageshake.sent = true;
    const onDismiss = vi.fn();
    renderModal(onDismiss);

    expect(onDismiss).toHaveBeenCalled();
  });
});

function renderModal(onDismiss = vi.fn()): void {
  render(
    <RageshakeRequestModal
      open
      onDismiss={onDismiss}
      rageshakeRequestId="request-id"
      roomId="!room:example.org"
    />,
  );
}
