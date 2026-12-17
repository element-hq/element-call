/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type MatrixClient } from "matrix-js-sdk";
import { type FC, type ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ClientContextProvider } from "../ClientContext";
import { E2eeType } from "../e2ee/e2eeType";
import type * as SettingsModal from "../settings/SettingsModal";
import type * as Matrix from "../utils/matrix";
import { RegisteredView } from "./RegisteredView";

const createRoom = vi.hoisted(() => vi.fn());
vi.mock("../utils/matrix", async (importOriginal) => ({
  ...(await importOriginal<typeof Matrix>()),
  createRoom,
}));
vi.mock("../settings/SettingsModal", async (importOriginal) => ({
  ...(await importOriginal<typeof SettingsModal>()),
  SettingsModal: ({ open, tab }: { open: boolean; tab: string }): ReactNode =>
    open ? <div role="dialog" aria-label={`Settings: ${tab}`} /> : null,
}));
vi.mock("./useGroupCallRooms", () => ({ useGroupCallRooms: (): [] => [] }));

const client = {
  getUserId: () => "@user:example.org",
  getUserIdLocalpart: () => "user",
  getUser: () => null,
} as unknown as MatrixClient;
const logout = vi.fn();

describe("RegisteredView", () => {
  beforeEach(() => {
    createRoom.mockReset();
    logout.mockReset();
  });

  it("creates a call under the name entered and goes to it", async () => {
    createRoom.mockResolvedValue({
      roomId: "!room:example.org",
      password: "secret",
    });
    const user = userEvent.setup();
    renderView();

    await user.type(
      screen.getByRole("textbox", { name: "Name of call" }),
      "Standup",
    );
    await user.click(screen.getByRole("button", { name: "Go" }));

    expect(createRoom).toHaveBeenCalledExactlyOnceWith(
      client,
      "Standup",
      E2eeType.SHARED_KEY,
    );
    expect(await screen.findByText(/^\/room\//)).toBeVisible();
  });

  it("does not create a call without a name", async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(screen.getByRole("button", { name: "Go" }));

    expect(createRoom).not.toHaveBeenCalled();
  });

  it("shows why creating the call failed", async () => {
    createRoom.mockRejectedValue(new Error("The server is on fire"));
    const user = userEvent.setup();
    renderView();

    await user.type(
      screen.getByRole("textbox", { name: "Name of call" }),
      "Standup",
    );
    await user.click(screen.getByRole("button", { name: "Go" }));

    expect(await screen.findByText("The server is on fire")).toBeVisible();
  });

  it("offers to join a call that already exists under that name", async () => {
    createRoom.mockRejectedValue({ errcode: "M_ROOM_IN_USE" });
    const user = userEvent.setup();
    renderView();

    await user.type(
      screen.getByRole("textbox", { name: "Name of call" }),
      "Standup",
    );
    await user.click(screen.getByRole("button", { name: "Go" }));
    await user.click(
      await screen.findByRole("button", { name: "Yes, join call" }),
    );

    expect(screen.getByText("/standup")).toBeVisible();
  });

  it("stays on the home screen when declining to join an existing call", async () => {
    createRoom.mockRejectedValue({ errcode: "M_ROOM_IN_USE" });
    const user = userEvent.setup();
    renderView();

    await user.type(
      screen.getByRole("textbox", { name: "Name of call" }),
      "Standup",
    );
    await user.click(screen.getByRole("button", { name: "Go" }));
    await user.click(await screen.findByRole("button", { name: "No" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("/")).toBeVisible();
  });

  it("opens the profile settings from the user menu", async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(screen.getByRole("button", { name: "Profile" }));
    await user.click(screen.getByRole("menuitem", { name: "user" }));

    expect(
      screen.getByRole("dialog", { name: "Settings: profile" }),
    ).toBeVisible();
  });

  it("opens the audio settings from the user menu", async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(screen.getByRole("button", { name: "Profile" }));
    await user.click(screen.getByRole("menuitem", { name: "Settings" }));

    expect(
      screen.getByRole("dialog", { name: "Settings: audio" }),
    ).toBeVisible();
  });

  it("signs out from the user menu", async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(screen.getByRole("button", { name: "Profile" }));
    await user.click(screen.getByRole("menuitem", { name: "Sign out" }));

    expect(logout).toHaveBeenCalledOnce();
  });

  it("offers a passwordless user to sign in instead of out", async () => {
    const user = userEvent.setup();
    renderView({ isPasswordlessUser: true });

    await user.click(screen.getByRole("button", { name: "Profile" }));
    expect(screen.queryByRole("menuitem", { name: "Sign out" })).toBeNull();
    await user.click(screen.getByRole("menuitem", { name: "Sign in" }));

    expect(screen.getByText("/login")).toBeVisible();
  });
});

function renderView({ isPasswordlessUser = false } = {}): void {
  render(
    <MemoryRouter>
      <ClientContextProvider
        value={{
          state: "valid",
          authenticated: {
            client,
            isPasswordlessUser,
            changePassword: vi.fn(),
            logout,
          },
          disconnected: false,
          supportedFeatures: { reactions: true },
          setClient: vi.fn(),
        }}
      >
        <RegisteredView client={client} />
      </ClientContextProvider>
      <CurrentPath />
    </MemoryRouter>,
  );
}

const CurrentPath: FC = () => <output>{useLocation().pathname}</output>;
