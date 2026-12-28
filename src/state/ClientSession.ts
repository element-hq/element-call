/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk";
import { logger } from "matrix-js-sdk/lib/logger";
import { catchError, from, map, of } from "rxjs";

import { type Behavior, constant } from "./Behavior";
import { type ObservableScope } from "./ObservableScope";

/**
 * What is read of a host-supplied client under a call, and by the client
 * context and analytics. Stable methods only, so a host's client, from the
 * host's own copy of matrix-js-sdk, will do.
 */
export type SuppliedClient = Pick<
  MatrixClient,
  // The disconnected banner, and stopping a client opened elsewhere
  | "on"
  | "off"
  | "stopClient"
  // Analytics, through `window.matrixclient`
  | "getCrypto"
  | "isGuest"
  | "getAccountDataFromServer"
  | "setAccountData"
  // Avatars
  | "mxcUrlToHttp"
  | "getAccessToken"
  // Rageshakes: who sends them, their crypto state, and asking others for theirs
  | "getUserId"
  | "getUser"
  | "credentials"
  | "getDeviceId"
  | "isKeyBackupKeyStored"
  | "sendEvent"
> & { secretStorage: Pick<MatrixClient["secretStorage"], "hasKey"> };

/**
 * A session of Element Call's own, as the standalone app stores it.
 */
export interface StoredSession {
  user_id: string;
  device_id: string;
  access_token: string;
  passwordlessUser: boolean;
}

/**
 * The client session is what every target has: the SPA, the widget and a
 * component host. It is read through `useClient` and `useClientSessionState`.
 *
 * That is why it only holds a `SuppliedClient`. The SPA's pages outside the
 * call view take the whole client from the `ClientManager` instead (see
 * `useLoggedInSpaClient`).
 */
export type ClientSessionState =
  | { state: "loading" }
  | { state: "signedOut" }
  | { state: "signedIn"; client: SuppliedClient; passwordlessUser: boolean }
  | { state: "error"; error: Error };

/**
 * A newly registered account, with its client started. Registering and signing
 * in are separate steps, as a caller may have more to do with the account
 * before the session changes hands — creating the call it was registered for,
 * say.
 */
export interface Registration {
  client: MatrixClient;
  setSignedIn: () => void;
}

/**
 * Where Element Call's client comes from. Every build has one: a session of
 * Element Call's own, or one a host has supplied.
 */
export interface ClientSession {
  state$: Behavior<ClientSessionState>;
}

/**
 * What can be done with a client created in EC (SPA). Widget and host client
 * wont have this, so only the SPA's own pages take it, and `RoomPage`, which
 * every build serves, takes it as `ClientManager | null`.
 */
export interface ClientManager {
  /** Signs in to the homeserver with a password, ending any current session. */
  login: (
    homeserver: string,
    username: string,
    password: string,
  ) => Promise<MatrixClient>;
  /** Registers an account on the default homeserver. */
  register: (
    username: string,
    password: string,
    displayName: string,
    recaptchaResponse: string,
    passwordlessUser: boolean,
  ) => Promise<Registration>;
  logout: () => Promise<void>;
  /**
   * The signed-in client, whole, for the SPA's own pages outside the call
   * view. Undefined while no one is signed in.
   */
  client$: Behavior<MatrixClient | undefined>;
}

/** No one signed in, and no session to act on. */
export const signedOutClientSession: ClientSession = {
  state$: constant({ state: "signedOut" }),
};

/**
 * A client supplied by the host, which owns the user's session: signed in from
 * the start, nothing to restore. Used for the component target.
 */
export function hostClientSession(client: SuppliedClient): ClientSession {
  return { state$: constant(signedIn(client)) };
}

/**
 * A client the host is still handing over.
 * Used for the embedded target, widget API.
 */
export function pendingHostClientSession(
  scope: ObservableScope,
  client: Promise<MatrixClient>,
): ClientSession {
  return {
    state$: scope.behavior<ClientSessionState>(
      from(client).pipe(
        map(signedIn),
        catchError((e) => {
          logger.error("Failed to obtain the host's client", e);
          return of<ClientSessionState>({ state: "error", error: e });
        }),
      ),
      { state: "loading" },
    ),
  };
}

function signedIn(client: SuppliedClient): ClientSessionState {
  return { state: "signedIn", client, passwordlessUser: false };
}
