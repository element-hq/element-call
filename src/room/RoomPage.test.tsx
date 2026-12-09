/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { type MatrixClient } from "matrix-js-sdk";
import { BehaviorSubject } from "rxjs";

import { RoomPage } from "./RoomPage";
import { ClientContextProvider } from "../ClientContext";
import {
  type ClientManager,
  type ClientSessionState,
} from "../state/ClientSession";
import { constant } from "../state/Behavior";
import { computeUrlParams, UrlParamsProvider } from "../UrlParams";
import { useLoadGroupCall } from "./useLoadGroupCall";

vi.mock("./useLoadGroupCall", () => ({
  useLoadGroupCall: vi.fn(() => ({ kind: "loading" })),
  CallTerminatedMessage: class extends Error {},
}));
vi.mock("./useRoomName", () => ({ useRoomName: () => null }));
vi.mock("../profile/useProfile", () => ({ useProfile: () => ({}) }));
vi.mock("./RoomAuthView", () => ({
  RoomAuthView: () => <span>room auth view</span>,
}));
vi.mock("../home/HomePage", () => ({
  HomePage: () => <span>home page</span>,
}));
vi.mock("./CallView", () => ({
  CallView: ({ isPasswordlessUser }: { isPasswordlessUser: boolean }) => (
    <span>call view, passwordless: {String(isPasswordlessUser)}</span>
  ),
}));
vi.mock("./KnockLobbyView", () => ({ KnockLobbyView: () => null }));
vi.mock("../CallMatrixBackend", () => ({
  createCallMatrixBackend: () => ({}),
}));

const room = { roomId: "!room:example.org" };

afterEach(() => vi.clearAllMocks());

test("waits for the session to be restored", () => {
  renderRoom({ state: "loading" }, "/call");
  expect(screen.getByRole("heading", { name: "Loading…" })).toBeVisible();
});

test("asks a signed-out user to join as a guest", () => {
  renderRoom({ state: "signedOut" }, "/call", mockManager());
  expect(screen.getByText("room auth view")).toBeVisible();
});

test("cannot sign in to a widget's session that is signed out", () => {
  silenceConsoleErrors();
  renderRoom({ state: "signedOut" }, "/call");
  expect(screen.getByText("Something went wrong")).toBeVisible();
  expect(screen.queryByText("room auth view")).toBeNull();
});

test("falls back to the home page without a room", () => {
  const state = signedIn(false);
  renderRoom(state, "/", mockManager(state.client as MatrixClient));
  expect(screen.getByText("home page")).toBeVisible();
});

test("has no home page to fall back to in a widget", () => {
  silenceConsoleErrors();
  renderRoom(signedIn(false), "/");
  expect(screen.getByText("Something went wrong")).toBeVisible();
  expect(screen.queryByText("home page")).toBeNull();
});

test("tells the call whether its user is passwordless", () => {
  vi.mocked(useLoadGroupCall).mockReturnValue({
    kind: "loaded",
    room,
    rtcSession: {},
  } as unknown as ReturnType<typeof useLoadGroupCall>);

  renderRoom(signedIn(true), "/call");
  expect(screen.getByText("call view, passwordless: true")).toBeVisible();
});

function signedIn(
  passwordlessUser: boolean,
): ClientSessionState & { state: "signedIn" } {
  return {
    state: "signedIn",
    client: {
      getUserId: () => "@alice:example.org",
      getRoom: () => room,
    } as unknown as MatrixClient,
    passwordlessUser,
  };
}

function mockManager(client?: MatrixClient): ClientManager {
  return {
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    client$: constant(client),
  };
}

function renderRoom(
  state: ClientSessionState,
  path: string,
  manager: ClientManager | null = null,
): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <UrlParamsProvider value={computeUrlParams()}>
        <ClientContextProvider
          value={{ state$: new BehaviorSubject<ClientSessionState>(state) }}
        >
          <RoomPage clientManager={manager} />
        </ClientContextProvider>
      </UrlParamsProvider>
    </MemoryRouter>,
  );
}

function silenceConsoleErrors(): void {
  // remove stack trace noise from the test output
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => spy.mockRestore());
}
