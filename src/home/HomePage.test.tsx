/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, onTestFinished, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { BrowserRouter } from "react-router-dom";
import { type MatrixClient } from "matrix-js-sdk";
import { BehaviorSubject } from "rxjs";

import { HomePage } from "./HomePage";
import { ClientContextProvider } from "../ClientContext";
import { constant } from "../state/Behavior";
import {
  type ClientManager,
  type ClientSessionState,
} from "../state/ClientSession";

vi.mock("./RegisteredView", () => ({
  RegisteredView: ({ client }: { client: MatrixClient }) => (
    <span>registered as {client.getUserId()}</span>
  ),
}));
vi.mock("./UnauthenticatedView", () => ({
  UnauthenticatedView: () => <span>unauthenticated</span>,
}));

test("waits for the session to be restored", () => {
  renderHome({ state: "loading" });
  expect(screen.getByRole("heading", { name: "Loading…" })).toBeVisible();
});

test("shows the session's error", () => {
  silenceConsoleErrors();
  renderHome({ state: "error", error: new Error("Opened elsewhere") });
  expect(screen.getByText("Something went wrong")).toBeVisible();
});

test("welcomes a signed-in user", () => {
  renderHome({
    state: "signedIn",
    client: { getUserId: () => "@alice:example.org" } as MatrixClient,
    passwordlessUser: false,
  });
  expect(screen.getByText("registered as @alice:example.org")).toBeVisible();
});

test("welcomes a widget's user, who has no client manager", () => {
  renderHome(
    {
      state: "signedIn",
      client: { getUserId: () => "@bob:example.org" } as MatrixClient,
      passwordlessUser: false,
    },
    null,
  );
  expect(screen.getByText("registered as @bob:example.org")).toBeVisible();
});

test("invites a signed-out user to start a call", () => {
  renderHome({ state: "signedOut" });
  expect(screen.getByText("unauthenticated")).toBeVisible();
});

test("cannot sign in to a host's session that is signed out", () => {
  silenceConsoleErrors();
  renderHome({ state: "signedOut" }, null);
  expect(screen.getByText("Something went wrong")).toBeVisible();
  expect(screen.queryByText("unauthenticated")).toBeNull();
});

function renderHome(
  state: ClientSessionState,
  manager: ClientManager | null = {
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    // The manager's client is the session's, whole
    client$: constant(
      state.state === "signedIn" ? (state.client as MatrixClient) : undefined,
    ),
  },
): void {
  render(
    <BrowserRouter>
      <ClientContextProvider
        value={{ state$: new BehaviorSubject<ClientSessionState>(state) }}
      >
        <HomePage clientManager={manager} />
      </ClientContextProvider>
    </BrowserRouter>,
  );
}

function silenceConsoleErrors(): void {
  // remove stack trace noise from the test output
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => spy.mockRestore());
}
