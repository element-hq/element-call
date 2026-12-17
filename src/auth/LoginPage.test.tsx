/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { TooltipProvider } from "@vector-im/compound-web";
import { type MatrixClient } from "matrix-js-sdk";
import { type FC } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { ClientContextProvider, type Session } from "../ClientContext";
import { Config } from "../config/Config";
import { LoginPage } from "./LoginPage";

const login = vi.hoisted(() => vi.fn());
vi.mock("./useInteractiveLogin", () => ({
  useInteractiveLogin: (): typeof login => login,
}));

const client = {} as MatrixClient;
const session = {} as Session;
const setClient = vi.fn();

describe("LoginPage", () => {
  beforeEach(() => {
    Config.initWith({
      default_server_config: {
        "m.homeserver": {
          base_url: "https://matrix.example.org",
          server_name: "example.org",
        },
      },
    });
    login.mockReset();
    setClient.mockReset();
  });
  afterAll(() => Config.initDefault());

  it("frames the username as a user ID on the default homeserver", () => {
    renderPage();

    expect(screen.getByText("@")).toBeVisible();
    expect(screen.getByText(":example.org")).toBeVisible();
  });

  it("logs in with the credentials entered and goes home", async () => {
    login.mockResolvedValue([client, session]);
    const user = userEvent.setup();
    renderPage();

    await logIn(user);

    expect(login).toHaveBeenCalledExactlyOnceWith(
      "https://matrix.example.org",
      "alice",
      "hunter2",
    );
    expect(await screen.findByText("/")).toBeVisible();
    expect(setClient).toHaveBeenCalledExactlyOnceWith(client, session);
  });

  it("goes back to where the user came from", async () => {
    login.mockResolvedValue([client, session]);
    const user = userEvent.setup();
    renderPage({ from: "/standup" });

    await logIn(user);

    expect(await screen.findByText("/standup")).toBeVisible();
  });

  it("keeps where the user came from when they go to register instead", async () => {
    const user = userEvent.setup();
    renderPage({ from: "/standup" });

    await user.click(screen.getByRole("link", { name: "Create an account" }));

    expect(screen.getByText("/register")).toBeVisible();
    expect(screen.getByText("returns to /standup")).toBeVisible();
  });

  it("shows why logging in failed and lets the user retry", async () => {
    login.mockRejectedValue(new Error("Invalid username or password"));
    const user = userEvent.setup();
    renderPage();

    await logIn(user);

    expect(
      await screen.findByText("Invalid username or password"),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Login" })).toHaveAttribute(
      "aria-disabled",
      "false",
    );
  });
});

async function logIn(user: UserEvent): Promise<void> {
  await user.type(screen.getByRole("textbox", { name: "Username" }), "alice");
  await user.type(screen.getByLabelText("Password"), "hunter2");
  await user.click(screen.getByRole("button", { name: "Login" }));
}

function renderPage(state?: { from: string }): void {
  render(
    <TooltipProvider>
      <MemoryRouter initialEntries={[{ pathname: "/login", state }]}>
        <ClientContextProvider
          value={{
            state: "valid",
            disconnected: false,
            supportedFeatures: { reactions: true },
            setClient,
          }}
        >
          <LoginPage />
        </ClientContextProvider>
        <CurrentPath />
      </MemoryRouter>
    </TooltipProvider>,
  );
}

const CurrentPath: FC = () => {
  const { pathname, state } = useLocation();
  return (
    <>
      <output>{pathname}</output>
      {state?.from && <output>returns to {state.from}</output>}
    </>
  );
};
