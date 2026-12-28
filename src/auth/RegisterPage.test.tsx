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
import { BehaviorSubject } from "rxjs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { ClientContextProvider } from "../ClientContext";
import { Config } from "../config/Config";
import { constant } from "../state/Behavior";
import {
  type ClientManager,
  type ClientSessionState,
} from "../state/ClientSession";
import { RegisterPage } from "./RegisterPage";

const mocks = vi.hoisted(() => ({ resetRecaptcha: vi.fn() }));
vi.mock("./useRecaptcha", () => ({
  useRecaptcha: (): object => ({
    execute: async () => Promise.resolve("recaptcha-response"),
    reset: mocks.resetRecaptcha,
    recaptchaId: "recaptcha",
  }),
}));
vi.mock("./useRegistrationTerms", () => ({
  useRegistrationTerms: (): object => ({ recaptchaKey: "site-key" }),
}));

const register = vi.fn<ClientManager["register"]>();
const setSignedIn = vi.fn();
const clientManager: ClientManager = {
  login: vi.fn(),
  register,
  logout: vi.fn(),
  client$: constant(undefined),
};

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
    register.mockReset();
    register.mockResolvedValue({ client: {} as MatrixClient, setSignedIn });
    setSignedIn.mockReset();
    mocks.resetRecaptcha.mockReset();
  });
  afterAll(() => Config.initDefault());

  it("waits for the session to be restored", () => {
    renderPage({ session: { state: "loading" } });

    expect(screen.getByRole("heading", { name: "Loading…" })).toBeVisible();
  });

  it("frames the username as a user ID on the default homeserver", () => {
    renderPage();

    expect(screen.getByText("@")).toBeVisible();
    expect(screen.getByText(":example.org")).toBeVisible();
  });

  it("registers the account entered, signs in and goes home", async () => {
    const user = userEvent.setup();
    renderPage();

    await submit(user, "hunter2", "hunter2");

    expect(register).toHaveBeenCalledExactlyOnceWith(
      "alice",
      "hunter2",
      "alice",
      "recaptcha-response",
      false,
    );
    expect(await screen.findByText("/")).toBeVisible();
    expect(setSignedIn).toHaveBeenCalledOnce();
  });

  it("upgrades a passwordless user to a full account", async () => {
    const user = userEvent.setup();
    renderPage({
      session: {
        state: "signedIn",
        client: { getUserId: () => "@guest:example.org" } as MatrixClient,
        passwordlessUser: true,
      },
    });

    await submit(user, "hunter2", "hunter2");

    expect(register).toHaveBeenCalledExactlyOnceWith(
      "alice",
      "hunter2",
      "alice",
      "recaptcha-response",
      true,
    );
  });

  it("goes back to where the user came from", async () => {
    const user = userEvent.setup();
    renderPage({ from: "/standup" });

    await submit(user, "hunter2", "hunter2");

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

    await submit(user, "hunter2", "hunter3");

    expect(register).not.toHaveBeenCalled();
    expect(screen.getByText("Passwords must match")).toBeVisible();
  });

  it("shows why registering failed and resets the captcha", async () => {
    register.mockRejectedValue(new Error("Username is taken"));
    const user = userEvent.setup();
    renderPage();

    await submit(user, "hunter2", "hunter2");

    expect(await screen.findByText("Username is taken")).toBeVisible();
    expect(mocks.resetRecaptcha).toHaveBeenCalledOnce();
    expect(screen.getByText("/register")).toBeVisible();
    expect(screen.getByRole("button", { name: "Register" })).toHaveAttribute(
      "aria-disabled",
      "false",
    );
  });
});

async function submit(
  user: UserEvent,
  password: string,
  confirmation: string,
): Promise<void> {
  await user.type(screen.getByRole("textbox", { name: "Username" }), "alice");
  await user.type(screen.getByLabelText("Password"), password);
  await user.type(screen.getByLabelText("Confirm password"), confirmation);
  await user.click(screen.getByRole("button", { name: "Register" }));
}

function renderPage({
  from,
  session = { state: "signedOut" },
}: { from?: string; session?: ClientSessionState } = {}): void {
  const state = from === undefined ? undefined : { from };
  render(
    <TooltipProvider>
      <MemoryRouter initialEntries={[{ pathname: "/register", state }]}>
        <ClientContextProvider
          value={{ state$: new BehaviorSubject<ClientSessionState>(session) }}
        >
          <RegisterPage clientManager={clientManager} />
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
