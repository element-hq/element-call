/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { constant } from "@element-hq/matrixrtc-sdk";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@vector-im/compound-web";
import { type MatrixClient } from "matrix-js-sdk";
import { type FC } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ClientContextProvider } from "../ClientContext";
import { E2eeType } from "../e2ee/e2eeType";
import { MediaDevicesContext } from "../MediaDevicesContext";
import { BackgroundEffectsProvider } from "../tracks/BackgroundEffectsContext";
import type * as Matrix from "../utils/matrix";
import { mockMediaDevices } from "../utils/test";
import { RegisteredView } from "./RegisteredView";

const createRoom = vi.hoisted(() => vi.fn());
vi.mock("../utils/matrix", async (importOriginal) => ({
  ...(await importOriginal<typeof Matrix>()),
  createRoom,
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
    logout.mockResolvedValue(undefined);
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

  it.each([
    ["profile", "user", "Your profile"],
    ["rageshake", "Report an issue", "Report an issue"],
    ["audio controls", "Audio controls", "Audio controls"],
    ["video controls", "Video controls", "Video controls"],
    ["preferences", "Preferences", "Preferences"],
  ])(
    "opens the %s modal from the user menu",
    async (_name, menuLabel, dialogTitle) => {
      const user = userEvent.setup();
      renderView();

      await user.click(screen.getByRole("button", { name: "Profile" }));
      await user.click(screen.getByRole("menuitem", { name: menuLabel }));

      expect(screen.getByRole("dialog", { name: dialogTitle })).toBeVisible();
    },
  );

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
    <TooltipProvider>
      <MediaDevicesContext value={mockMediaDevices({})}>
        <BackgroundEffectsProvider
          effects={{
            state$: constant({ supported: true, processor: undefined }),
          }}
        >
          <MemoryRouter>
            <ClientContextProvider
              value={{
                state$: constant({
                  state: "signedIn",
                  client,
                  passwordlessUser: isPasswordlessUser,
                }),
              }}
            >
              <RegisteredView
                client={client}
                clientManager={{
                  login: vi.fn(),
                  register: vi.fn(),
                  logout,
                  client$: constant(client),
                }}
              />
            </ClientContextProvider>
            <CurrentPath />
          </MemoryRouter>
        </BackgroundEffectsProvider>
      </MediaDevicesContext>
    </TooltipProvider>,
  );
}

const CurrentPath: FC = () => <output>{useLocation().pathname}</output>;
