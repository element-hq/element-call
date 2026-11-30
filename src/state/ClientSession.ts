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
  // The room's encryption system
  | "getRoom"
  // Avatars
  | "mxcUrlToHttp"
  | "getAccessToken"
  // Rageshakes: who sends them, their crypto state, and asking others for theirs
  | "getUserId"
  | "getUser"
  | "credentials"
  | "deviceId"
  | "secretStorage"
  | "isKeyBackupKeyStored"
  | "sendEvent"
>;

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
 * The client session is used for any component
 * using the useClientSession hook and for the SPA
 * pages outside in call view.
 *
 * That is why it contains a full MatrixClient.
 */
export type ClientSessionState =
  | { state: "loading" }
  | { state: "signedOut" }
  | { state: "signedIn"; client: MatrixClient; passwordlessUser: boolean }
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
 * wont have this, so views take it as a `ClientManager | null` prop.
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
  // STOP GAP: held as a whole client, as the standalone and widget pages need
  // one. A component host's client is only read through `SuppliedClient`.
  return { state$: constant(signedIn(client as MatrixClient)) };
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

function signedIn(client: MatrixClient): ClientSessionState {
  return { state: "signedIn", client, passwordlessUser: false };
}
