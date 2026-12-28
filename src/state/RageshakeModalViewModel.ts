/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Behavior, type ObservableScope } from "@element-hq/matrixrtc-sdk";
import copy from "copy-to-clipboard";
import { logger } from "matrix-js-sdk/lib/logger";
import {
  map,
  merge,
  type Observable,
  Subject,
  switchMap,
  from,
  catchError,
  of,
  startWith,
  concat,
} from "rxjs";

import { type ClientRageshakeParts } from "../rageshake/collect";
import { downloadRageshake } from "../rageshake/download";

export interface RageshakeModalViewModel {
  open$: Behavior<boolean>;
  dismiss: () => void;
  // TODO: Perhaps refactor useSubmitRageshake into the view model here so we
  // don't need to expose the room ID to the view
  roomId: string | undefined;
  hostname: string;
  version: string;
  copyVersion: () => void;
  /**
   * The state of the 'download logs' button.
   */
  downloadLogs$: Behavior<
    | {
        state: "ready";
        /**
         * Trigger the download.
         */
        download: () => void;
        /**
         * The error from the previous download attempt, if any.
         */
        error?: Error;
      }
    | { state: "downloading" }
  >;
}

interface Props {
  scope: ObservableScope;
  /**
   * Emits whenever the user wishes to show the modal.
   */
  show$: Observable<void>;
  roomId: string | undefined;
  client: ClientRageshakeParts;
}

export function createRageshakeModalViewModel({
  scope,
  show$,
  roomId,
  client,
}: Props): RageshakeModalViewModel {
  const dismiss$ = new Subject<void>();
  const copyVersion$ = new Subject<void>();
  const triggerLogsDownload$ = new Subject<void>();

  const version = import.meta.env.VITE_APP_VERSION || "dev";
  copyVersion$.pipe(scope.bind()).subscribe(() => copy(version));

  return {
    open$: scope.behavior(
      merge(
        show$.pipe(map(() => true)),
        merge(dismiss$, copyVersion$).pipe(map(() => false)),
      ),
      false,
    ),
    dismiss: () => dismiss$.next(),
    roomId,
    hostname: window.location.hostname,
    version,
    copyVersion: () => copyVersion$.next(),

    downloadLogs$: scope.behavior(
      triggerLogsDownload$.pipe(
        // Whenever a download is triggered...
        switchMap(() =>
          concat(
            // start in the 'downloading' state
            of({ state: "downloading" as const }),
            // then return to 'ready' state, with the resulting error (if any).
            from(downloadRageshake(client)).pipe(
              catchError((error) => {
                logger.error("Failed to download rageshake", error);
                return of(error);
              }),
              map((error) => ({
                state: "ready" as const,
                download: () => triggerLogsDownload$.next(),
                error: error instanceof Error ? error : undefined,
              })),
            ),
          ),
        ),
        startWith({
          state: "ready" as const,
          download: () => triggerLogsDownload$.next(),
        }),
      ),
    ),
  };
}
