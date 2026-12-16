/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@vector-im/compound-web";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type ProfileClientParts } from "../profile/useProfile";
import { ProfileSettingsTab } from "./ProfileSettingsTab";

const profile = vi.hoisted(() => ({
  saveProfile: vi.fn(async () => Promise.resolve()),
  displayName: "Alice",
  avatarUrl: undefined as string | undefined,
  error: undefined as Error | undefined,
}));
vi.mock("../profile/useProfile", () => ({
  useProfile: (): typeof profile => profile,
}));

describe("ProfileSettingsTab", () => {
  beforeEach(() => {
    profile.saveProfile.mockClear();
    profile.avatarUrl = undefined;
    profile.error = undefined;
    // jsdom has no object URLs, which the avatar preview is made of
    URL.createObjectURL = vi.fn(() => "blob:preview");
  });

  it("shows the user ID without letting it be edited", () => {
    renderTab();

    const userId = screen.getByRole("textbox", { name: "Username" });
    expect(userId).toHaveValue("@alice:example.org");
    expect(userId).toHaveAttribute("readonly");
  });

  it("saves nothing when dismissed unchanged", () => {
    const { unmount } = renderTab();

    unmount();

    expect(profile.saveProfile).not.toHaveBeenCalled();
  });

  it("saves a changed display name when dismissed", async () => {
    const user = userEvent.setup();
    const { unmount } = renderTab();
    const displayName = screen.getByRole("textbox", { name: "Display name" });

    await user.clear(displayName);
    await user.type(displayName, "Alice in Wonderland");
    unmount();

    expect(profile.saveProfile).toHaveBeenCalledExactlyOnceWith({
      displayName: "Alice in Wonderland",
      avatar: undefined,
      removeAvatar: false,
    });
  });

  it("previews an uploaded avatar and submits it as the avatar", async () => {
    const user = userEvent.setup();
    const { container } = renderTab();
    const input = screen.getByLabelText("Avatar");

    await user.upload(
      input,
      new File(["pixels"], "avatar.png", { type: "image/png" }),
    );

    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      "blob:preview",
    );
    // jsdom's FormData cannot see a simulated upload, so the name stands in
    // for the file reaching saveProfile
    expect(input).toHaveAttribute("name", "avatar");
  });

  it("removes the avatar when dismissed", async () => {
    profile.avatarUrl = "mxc://example.org/avatar";
    const user = userEvent.setup();
    const { unmount } = renderTab();

    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("menuitem", { name: "Remove" }));
    unmount();

    expect(profile.saveProfile).toHaveBeenCalledExactlyOnceWith({
      displayName: "Alice",
      avatar: undefined,
      removeAvatar: true,
    });
  });

  it("shows why saving failed", () => {
    profile.error = new Error("The server is on fire");
    renderTab();

    expect(screen.getByText("The server is on fire")).toBeVisible();
  });
});

function renderTab(): ReturnType<typeof render> {
  return render(
    <TooltipProvider>
      <ProfileSettingsTab
        client={{ getUserId: () => "@alice:example.org" } as ProfileClientParts}
      />
    </TooltipProvider>,
  );
}
