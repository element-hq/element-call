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

import { ClientContextProvider, type Session } from "../ClientContext";
import { E2eeType } from "../e2ee/e2eeType";
import type * as Matrix from "../utils/matrix";
import { UnauthenticatedView } from "./UnauthenticatedView";

const mocks = vi.hoisted(() => ({
  createRoom: vi.fn(),
  register: vi.fn(),
  resetRecaptcha: vi.fn(),
}));
vi.mock("../utils/matrix", async (importOriginal) => ({
  ...(await importOriginal<typeof Matrix>()),
  createRoom: mocks.createRoom,
}));
vi.mock("../auth/useInteractiveRegistration", () => ({
  useInteractiveRegistration: (): object => ({ register: mocks.register }),
}));
vi.mock("../auth/useRecaptcha", () => ({
  useRecaptcha: (): object => ({
    execute: async () => Promise.resolve("recaptcha-response"),
    reset: mocks.resetRecaptcha,
    recaptchaId: "recaptcha",
  }),
}));
vi.mock("../UserMenuContainer", () => ({
  UserMenuContainer: (): null => null,
}));

const client = {} as MatrixClient;
const session = {} as Session;
const setClient = vi.fn();

describe("UnauthenticatedView", () => {
  beforeEach(() => {
    mocks.createRoom.mockReset();
    mocks.register.mockReset();
    mocks.register.mockResolvedValue([client, session]);
    mocks.resetRecaptcha.mockReset();
    setClient.mockReset();
  });

  it("registers a guest, creates the call and goes to it", async () => {
    mocks.createRoom.mockResolvedValue({
      roomId: "!room:example.org",
      password: "secret",
    });
    const user = userEvent.setup();
    renderView();

    await startCall(user);

    expect(mocks.register).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      expect.any(String),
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
    expect(setClient).toHaveBeenCalledExactlyOnceWith(client, session);
  });

  it("registers nobody without a call name and a display name", async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(screen.getByRole("button", { name: "Go" }));

    expect(mocks.register).not.toHaveBeenCalled();
  });

  it("shows why starting the call failed and resets the captcha", async () => {
    mocks.register.mockRejectedValue(new Error("The server is on fire"));
    const user = userEvent.setup();
    renderView();

    await startCall(user);

    expect(await screen.findByText("The server is on fire")).toBeVisible();
    expect(mocks.resetRecaptcha).toHaveBeenCalledOnce();
    expect(setClient).not.toHaveBeenCalled();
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
      <ClientContextProvider
        value={{
          state: "valid",
          disconnected: false,
          supportedFeatures: { reactions: true },
          setClient,
        }}
      >
        <UnauthenticatedView />
      </ClientContextProvider>
      <CurrentPath />
    </MemoryRouter>,
  );
}

const CurrentPath: FC = () => <output>{useLocation().pathname}</output>;
