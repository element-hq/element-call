/*
Copyright 2021-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type FC, useEffect, createContext, use, type JSX } from "react";
import { type MatrixClient } from "matrix-js-sdk";

import { ErrorPage } from "./FullScreenView";
import { PosthogAnalytics } from "./analytics/PosthogAnalytics";
import { useBehavior } from "./useBehavior";
import { constant } from "./state/Behavior";
import {
  type ClientManager,
  type ClientSession,
  type ClientSessionState,
  signedOutClientSession,
  type SuppliedClient,
} from "./state/ClientSession";

declare global {
  interface Window {
    matrixclient: SuppliedClient;
    passwordlessUser: boolean;
  }
}

// Without a provider, no one is signed in
const ClientContext = createContext<ClientSession>(signedOutClientSession);

export const ClientContextProvider = ClientContext.Provider;

export const useClientSessionState = (): ClientSessionState =>
  useBehavior(use(ClientContext).state$);

export function useClient(): SuppliedClient | undefined {
  const state = useClientSessionState();
  return state.state === "signedIn" ? state.client : undefined;
}

const noClient$ = constant(undefined);

/**
 * The SPA's whole client, for its own pages outside the call view. Undefined
 * while no one is signed in, and wherever the session is a host's (no client
 * manager).
 */
export function useLoggedInSpaClient(
  clientManager: ClientManager | null,
): MatrixClient | undefined {
  return useBehavior(clientManager?.client$ ?? noClient$);
}

interface Props {
  children: JSX.Element;
  /** A session from Element Call SPA, a widget, or the host (EW). */
  session: ClientSession;
}

export const ClientProvider: FC<Props> = ({ children, session }) => {
  const state = useBehavior(session.state$);

  useEffect(() => {
    if (state.state !== "signedIn") return;
    window.matrixclient = state.client;
    window.passwordlessUser = state.passwordlessUser;

    if (PosthogAnalytics.hasInstance())
      PosthogAnalytics.instance.onLoginStatusChanged();
    // Analytics follow the user's choices whoever the client belongs to
    if (PosthogAnalytics.instance.isEnabled())
      PosthogAnalytics.instance.startListeningToSettingsChanges();
  }, [state]);

  if (state.state === "error") return <ErrorPage error={state.error} />;

  return <ClientContext value={session}>{children}</ClientContext>;
};
