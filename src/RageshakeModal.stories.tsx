/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, mocked, screen, userEvent } from "storybook/test";

import { useRageshakeRequest, useSubmitRageshake } from "./rageshake/submit";
import { RageshakeModal } from "./RageshakeModal";
import { constant } from "./state/Behavior";
import { type RageshakeModalViewModel } from "./state/RageshakeModalViewModel";

const meta = {
  beforeEach: () => {
    mocked(useSubmitRageshake).mockReturnValue({
      submitRageshake: fn().mockResolvedValue(undefined),
      sending: false,
      sent: false,
      available: true,
    });
    mocked(useRageshakeRequest).mockReturnValue(() => {});
  },
  component: RageshakeModal,
  tags: ["!autodocs"], // Modals don't fit well into a docs page
} satisfies Meta<typeof RageshakeModal>;

export default meta;
type Story = StoryObj<typeof meta>;

const defaultVm: RageshakeModalViewModel = {
  open$: constant(true),
  dismiss: fn(),
  roomId: "!room:example.org",
  hostname: "call.element.io",
  version: "v1.0.0",
  copyVersion: fn(),
  downloadLogs$: constant({ state: "ready", download: fn() }),
};

export const Default: Story = {
  args: { vm: defaultVm },
  play: async ({ args }) => {
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await expect(args.vm.dismiss).toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Copy" }));
    await expect(args.vm.copyVersion).toHaveBeenCalled();
    const toast = screen.queryByRole("dialog", { name: "Copied to clipboard" });
    if (toast) await userEvent.click(toast); // Dismiss toast if still open

    await userEvent.click(
      screen.getByRole("button", { name: "Download logs" }),
    );
    await expect(
      (
        args.vm.downloadLogs$.value as typeof args.vm.downloadLogs$.value & {
          state: "ready";
        }
      ).download,
    ).toHaveBeenCalled();

    // Verify that form respects the 'include debug logs' option by first
    // submitting rageshake without debug logs
    await userEvent.type(
      screen.getByRole("textbox", { name: "Description" }),
      "Something went wrong.",
    );
    await userEvent.click(
      screen.getByRole("checkbox", {
        name: "Include debug logs",
        checked: true,
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Submit" }));
    await expect(useSubmitRageshake().submitRageshake).toHaveBeenCalledWith({
      description: "Something went wrong.",
      sendLogs: false,
      rageshakeRequestId: expect.any(String),
      roomId: "!room:example.org",
    });

    // Submit rageshake again *with* debug logs
    await userEvent.click(
      screen.getByRole("checkbox", {
        name: "Include debug logs",
        checked: false,
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Submit" }));
    await expect(useSubmitRageshake().submitRageshake).toHaveBeenCalledWith({
      description: "Something went wrong.",
      sendLogs: true,
      rageshakeRequestId: expect.any(String),
      roomId: "!room:example.org",
    });
  },
};

export const Downloading: Story = {
  args: {
    vm: { ...defaultVm, downloadLogs$: constant({ state: "downloading" }) },
  },
  play: async () => {
    await expect(
      screen.getByRole("button", { name: "Downloading logs…" }),
    ).toHaveAttribute("aria-disabled", "true");
  },
};

export const DownloadError: Story = {
  args: {
    vm: {
      ...defaultVm,
      downloadLogs$: constant({
        state: "ready",
        download: fn(),
        error: new Error("Something went wrong."),
      }),
    },
  },
  play: () => {
    screen.getByText("Something went wrong.");
  },
};

export const Submitting: Story = {
  beforeEach: () => {
    mocked(useSubmitRageshake).mockReturnValue({
      submitRageshake: fn().mockResolvedValue(undefined),
      sending: true,
      sent: false,
      available: true,
    });
  },
  args: { vm: defaultVm },
  play: async () => {
    await expect(
      screen.getByRole("button", { name: "Submitting…" }),
    ).toHaveAttribute("aria-disabled", "true");
  },
};

export const Submitted: Story = {
  beforeEach: () => {
    mocked(useSubmitRageshake).mockReturnValue({
      submitRageshake: fn().mockResolvedValue(undefined),
      sending: false,
      sent: true,
      available: true,
    });
  },
  args: { vm: defaultVm },
  play: async () => {
    screen.getByText("Thanks, we received your feedback!");
    await expect(screen.queryByRole("button", { name: "Submit" })).toBe(null);
  },
};

export const SubmissionError: Story = {
  beforeEach: () => {
    mocked(useSubmitRageshake).mockReturnValue({
      submitRageshake: fn().mockResolvedValue(undefined),
      sending: false,
      sent: false,
      error: new Error("Something went wrong."),
      available: true,
    });
  },
  args: { vm: defaultVm },
  play: () => {
    screen.getByText("Something went wrong.");
    screen.getByRole("button", { name: "Submit" });
  },
};

export const NoRageshakeServer: Story = {
  beforeEach: () => {
    mocked(useSubmitRageshake).mockReturnValue({
      submitRageshake: fn().mockResolvedValue(undefined),
      sending: false,
      sent: false,
      available: false,
    });
  },
  args: { vm: defaultVm },
  play: async () => {
    await expect(screen.queryByRole("button", { name: "Submit" })).toBe(null);
  },
};
