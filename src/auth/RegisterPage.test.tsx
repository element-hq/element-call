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
import { RegisterPage } from "./RegisterPage";

const mocks = vi.hoisted(() => ({
  register: vi.fn(),
  resetRecaptcha: vi.fn(),
}));
vi.mock("./useInteractiveRegistration", () => ({
  useInteractiveRegistration: (): object => ({ register: mocks.register }),
}));
vi.mock("./useRecaptcha", () => ({
  useRecaptcha: (): object => ({
    execute: async () => Promise.resolve("recaptcha-response"),
    reset: mocks.resetRecaptcha,
    recaptchaId: "recaptcha",
  }),
}));

const client = {} as MatrixClient;
const session = {} as Session;
const setClient = vi.fn();

describe("RegisterPage", () => {
  beforeEach(() => {
    Config.initWith({
      default_server_config: {
        "m.homeserver": {
          base_url: "https://matrix.example.org",
          server_name: "example.org",
        },
      },
    });
    mocks.register.mockReset();
    mocks.resetRecaptcha.mockReset();
    setClient.mockReset();
  });
  afterAll(() => Config.initDefault());

  it("frames the username as a user ID on the default homeserver", () => {
    renderPage();

    expect(screen.getByText("@")).toBeVisible();
    expect(screen.getByText(":example.org")).toBeVisible();
  });

  it("registers the account entered and goes home", async () => {
    mocks.register.mockResolvedValue([client, session]);
    const user = userEvent.setup();
    renderPage();

    await register(user, "hunter2", "hunter2");

    expect(mocks.register).toHaveBeenCalledExactlyOnceWith(
      "alice",
      "hunter2",
      "alice",
      "recaptcha-response",
      false,
    );
    expect(await screen.findByText("/")).toBeVisible();
    expect(setClient).toHaveBeenCalledExactlyOnceWith(client, session);
  });

  it("goes back to where the user came from", async () => {
    mocks.register.mockResolvedValue([client, session]);
    const user = userEvent.setup();
    renderPage({ from: "/standup" });

    await register(user, "hunter2", "hunter2");

    expect(await screen.findByText("/standup")).toBeVisible();
  });

  it("keeps where the user came from when they go to log in instead", async () => {
    const user = userEvent.setup();
    renderPage({ from: "/standup" });

    await user.click(screen.getByRole("link", { name: "Log in" }));

    expect(screen.getByText("/login")).toBeVisible();
    expect(screen.getByText("returns to /standup")).toBeVisible();
  });

  it("registers nobody and says why when the passwords differ", async () => {
    const user = userEvent.setup();
    renderPage();

    await register(user, "hunter2", "hunter3");

    expect(mocks.register).not.toHaveBeenCalled();
    expect(screen.getByText("Passwords must match")).toBeVisible();
  });

  it("shows why registering failed and resets the captcha", async () => {
    mocks.register.mockRejectedValue(new Error("Username is taken"));
    const user = userEvent.setup();
    renderPage();

    await register(user, "hunter2", "hunter2");

    expect(await screen.findByText("Username is taken")).toBeVisible();
    expect(mocks.resetRecaptcha).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Register" })).toHaveAttribute(
      "aria-disabled",
      "false",
    );
  });
});

async function register(
  user: UserEvent,
  password: string,
  confirmation: string,
): Promise<void> {
  await user.type(screen.getByRole("textbox", { name: "Username" }), "alice");
  await user.type(screen.getByLabelText("Password"), password);
  await user.type(screen.getByLabelText("Confirm password"), confirmation);
  await user.click(screen.getByRole("button", { name: "Register" }));
}

function renderPage(state?: { from: string }): void {
  render(
    <TooltipProvider>
      <MemoryRouter initialEntries={[{ pathname: "/register", state }]}>
        <ClientContextProvider
          value={{
            state: "valid",
            disconnected: false,
            supportedFeatures: { reactions: true },
            setClient,
          }}
        >
          <RegisterPage />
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
