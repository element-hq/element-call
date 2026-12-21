/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Behavior, type ObservableScope } from "@element-hq/matrixrtc-sdk";
import { map, merge, type Observable, Subject } from "rxjs";

import { type HostBridge } from "../HostBridge";
import { type ProfileClientParts } from "../profile/useProfile";

export interface ProfileModalViewModel {
  open$: Behavior<boolean>;
  dismiss: () => void;
  // TODO: Refactor the necessary useProfile code into the view model here so
  // that we don't need to expose the client to the view
  client: ProfileClientParts;
  userId: string;
}

interface Props {
  scope: ObservableScope;
  /**
   * Emits whenever the user wishes to show the modal.
   */
  show$: Observable<void>;
  client: ProfileClientParts;
  hostBridge: Pick<HostBridge, "supportsProfileChanges">;
}

export function createProfileModalViewModel({
  scope,
  show$,
  client,
  hostBridge,
}: Props): ProfileModalViewModel | undefined {
  if (!hostBridge.supportsProfileChanges) return undefined;

  const dismiss$ = new Subject<void>();
  return {
    open$: scope.behavior(
      merge(show$.pipe(map(() => true)), dismiss$.pipe(map(() => false))),
      false,
    ),
    dismiss: () => dismiss$.next(),
    client,
    userId: client.getUserId()!,
  };
}
