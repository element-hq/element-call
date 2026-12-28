/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { constant } from "../state/Behavior";
import { type ClientManager } from "../state/ClientSession";
import { computeUrlParams, UrlParamsProvider } from "../UrlParams";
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

const clientManager: ClientManager = {
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  client$: constant(undefined),
};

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

  it("registers the user the URL names without asking", () => {
    registerPasswordlessUser.mockReturnValue(new Promise(() => {}));
    renderView("Alice");

    expect(registerPasswordlessUser).toHaveBeenCalledExactlyOnceWith("Alice");
    expect(screen.getByRole("heading", { name: "Loading…" })).toBeVisible();
  });

  it("asks for a display name when registering the URL's user fails", async () => {
    registerPasswordlessUser.mockRejectedValue(new Error("Nope"));
    renderView("Alice");

    expect(
      await screen.findByRole("textbox", { name: "Display name" }),
    ).toBeVisible();
  });
});

function renderView(displayName: string | null = null): void {
  render(
    <MemoryRouter>
      <UrlParamsProvider value={{ ...computeUrlParams(), displayName }}>
        <RoomAuthView clientManager={clientManager} />
      </UrlParamsProvider>
    </MemoryRouter>,
  );
}
