/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, expect, test, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { RoomAuthView } from "./RoomAuthView";
import { type ClientManager } from "../state/ClientSession";
import { constant } from "../state/Behavior";
import { computeUrlParams, HeaderStyle, UrlParamsProvider } from "../UrlParams";

vi.mock("../auth/useRegisterPasswordlessUser", () => ({
  useRegisterPasswordlessUser: () => ({ registerPasswordlessUser }),
}));

const registerPasswordlessUser = vi.fn();

afterEach(() => vi.clearAllMocks());

test("asks for a display name", () => {
  renderAuthView(null);
  expect(screen.getByRole("textbox", { name: "Display name" })).toBeVisible();
  expect(registerPasswordlessUser).not.toHaveBeenCalled();
});

test("registers the user the URL names without asking", () => {
  registerPasswordlessUser.mockReturnValue(new Promise(() => {}));
  renderAuthView("Alice");
  expect(registerPasswordlessUser).toHaveBeenCalledWith("Alice");
  expect(screen.getByRole("heading", { name: "Loading…" })).toBeVisible();
});

test("asks for a display name when registering the URL's user fails", async () => {
  registerPasswordlessUser.mockRejectedValue(new Error("Nope"));
  renderAuthView("Alice");
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Display name" })).toBeVisible(),
  );
});

function renderAuthView(displayName: string | null): void {
  const manager: ClientManager = {
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    client$: constant(undefined),
  };
  render(
    <MemoryRouter>
      <UrlParamsProvider
        value={{ ...computeUrlParams(), header: HeaderStyle.None, displayName }}
      >
        <RoomAuthView clientManager={manager} />
      </UrlParamsProvider>
    </MemoryRouter>,
  );
}
