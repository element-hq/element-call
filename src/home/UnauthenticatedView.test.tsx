/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { type MatrixClient } from "matrix-js-sdk";
import { type FC } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { E2eeType } from "../e2ee/e2eeType";
import { constant } from "../state/Behavior";
import { type ClientManager } from "../state/ClientSession";
import { computeUrlParams, UrlParamsProvider } from "../UrlParams";
import type * as Matrix from "../utils/matrix";
import { UnauthenticatedView } from "./UnauthenticatedView";

const mocks = vi.hoisted(() => ({
  createRoom: vi.fn(),
  resetRecaptcha: vi.fn(),
}));
vi.mock("../utils/matrix", async (importOriginal) => ({
  ...(await importOriginal<typeof Matrix>()),
  createRoom: mocks.createRoom,
}));
vi.mock("../auth/useRegistrationTerms", () => ({
  useRegistrationTerms: (): object => ({ recaptchaKey: "site-key" }),
}));
vi.mock("../auth/useRecaptcha", () => ({
  useRecaptcha: (): object => ({
    execute: async () => Promise.resolve("recaptcha-response"),
    reset: mocks.resetRecaptcha,
    recaptchaId: "recaptcha",
  }),
}));

const client = {} as MatrixClient;
const register = vi.fn<ClientManager["register"]>();
const setSignedIn = vi.fn();
const clientManager: ClientManager = {
  login: vi.fn(),
  register,
  logout: vi.fn(),
  client$: constant(undefined),
};

describe("UnauthenticatedView", () => {
  beforeEach(() => {
    mocks.createRoom.mockReset();
    mocks.resetRecaptcha.mockReset();
    register.mockReset();
    register.mockResolvedValue({ client, setSignedIn });
    setSignedIn.mockReset();
  });

  it("registers a guest, creates the call, signs them in and goes to it", async () => {
    mocks.createRoom.mockResolvedValue({
      roomId: "!room:example.org",
      password: "secret",
    });
    const user = userEvent.setup();
    renderView();

    await startCall(user);

    expect(register).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      expect.stringMatching(/^.{16}$/),
      "Alice",
      "recaptcha-response",
      true,
    );
    expect(mocks.createRoom).toHaveBeenCalledExactlyOnceWith(
      client,
      "Standup",
      E2eeType.SHARED_KEY,
    );
    expect(await screen.findByText(/^\/room\//)).toBeVisible();
    expect(setSignedIn).toHaveBeenCalledOnce();
  });

  it("signs in only once the user chooses to join a call that exists", async () => {
    mocks.createRoom.mockRejectedValue({ errcode: "M_ROOM_IN_USE" });
    const user = userEvent.setup();
    renderView();

    await startCall(user);

    const join = await screen.findByRole("button", { name: "Yes, join call" });
    expect(setSignedIn).not.toHaveBeenCalled();
    await user.click(join);
    expect(setSignedIn).toHaveBeenCalledOnce();
    expect(await screen.findByText("/standup")).toBeVisible();
  });

  it("registers nobody without a call name and a display name", async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(screen.getByRole("button", { name: "Go" }));

    expect(register).not.toHaveBeenCalled();
  });

  it("shows why starting the call failed and resets the captcha", async () => {
    register.mockRejectedValue(new Error("The server is on fire"));
    const user = userEvent.setup();
    renderView();

    await startCall(user);

    expect(await screen.findByText("The server is on fire")).toBeVisible();
    expect(mocks.resetRecaptcha).toHaveBeenCalledOnce();
    expect(mocks.createRoom).not.toHaveBeenCalled();
    expect(setSignedIn).not.toHaveBeenCalled();
  });
});

async function startCall(user: UserEvent): Promise<void> {
  await user.type(
    screen.getByRole("textbox", { name: "Name of call" }),
    "Standup",
  );
  await user.type(
    screen.getByRole("textbox", { name: "Display name" }),
    "Alice",
  );
  await user.click(screen.getByRole("button", { name: "Go" }));
}

function renderView(): void {
  render(
    <MemoryRouter>
      <UrlParamsProvider value={computeUrlParams()}>
        <UnauthenticatedView clientManager={clientManager} />
        <CurrentPath />
      </UrlParamsProvider>
    </MemoryRouter>,
  );
}

const CurrentPath: FC = () => <output>{useLocation().pathname}</output>;
