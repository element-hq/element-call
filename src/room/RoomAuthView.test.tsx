/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RoomAuthView } from "./RoomAuthView";

const registerPasswordlessUser = vi.hoisted(() =>
  vi.fn(async (_displayName: string) => Promise.resolve()),
);
vi.mock("../auth/useRegisterPasswordlessUser", () => ({
  useRegisterPasswordlessUser: (): object => ({
    registerPasswordlessUser,
    recaptchaId: "recaptcha",
  }),
}));
vi.mock("../UserMenuContainer", () => ({
  UserMenuContainer: (): null => null,
}));

describe("RoomAuthView", () => {
  beforeEach(() => {
    registerPasswordlessUser.mockReset();
    registerPasswordlessUser.mockResolvedValue();
  });

  it("registers a guest under the display name entered", async () => {
    const user = userEvent.setup();
    renderView();

    await user.type(
      screen.getByRole("textbox", { name: "Display name" }),
      "Alice",
    );
    await user.click(screen.getByRole("button", { name: "Continue" }));

    expect(registerPasswordlessUser).toHaveBeenCalledExactlyOnceWith("Alice");
    expect(screen.getByRole("button", { name: "Loading…" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("does not register a guest without a display name", async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(screen.getByRole("button", { name: "Continue" }));

    expect(registerPasswordlessUser).not.toHaveBeenCalled();
  });

  it("shows why registering failed and lets the user retry", async () => {
    registerPasswordlessUser.mockRejectedValue(
      new Error("The server is on fire"),
    );
    const user = userEvent.setup();
    renderView();

    await user.type(
      screen.getByRole("textbox", { name: "Display name" }),
      "Alice",
    );
    await user.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByText("The server is on fire")).toBeVisible();
    expect(screen.getByRole("button", { name: "Continue" })).toHaveAttribute(
      "aria-disabled",
      "false",
    );
  });
});

function renderView(): void {
  render(
    <MemoryRouter>
      <RoomAuthView />
    </MemoryRouter>,
  );
}
