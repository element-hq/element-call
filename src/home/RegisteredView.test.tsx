/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type MatrixClient } from "matrix-js-sdk";
import { type FC } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { E2eeType } from "../e2ee/e2eeType";
import type * as Matrix from "../utils/matrix";
import { RegisteredView } from "./RegisteredView";

const createRoom = vi.hoisted(() => vi.fn());
vi.mock("../utils/matrix", async (importOriginal) => ({
  ...(await importOriginal<typeof Matrix>()),
  createRoom,
}));
vi.mock("./useGroupCallRooms", () => ({ useGroupCallRooms: (): [] => [] }));
vi.mock("../UserMenuContainer", () => ({
  UserMenuContainer: (): null => null,
}));

const client = {} as MatrixClient;

describe("RegisteredView", () => {
  beforeEach(() => {
    createRoom.mockReset();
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
});

function renderView(): void {
  render(
    <MemoryRouter>
      <RegisteredView client={client} />
      <CurrentPath />
    </MemoryRouter>,
  );
}

const CurrentPath: FC = () => <output>{useLocation().pathname}</output>;
