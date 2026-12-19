/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Behavior, type ObservableScope } from "@element-hq/matrixrtc-sdk";
import { map, merge, type Observable, Subject } from "rxjs";

export interface VideoControlsModalViewModel {
  open$: Behavior<boolean>;
  dismiss: () => void;
}

interface Props {
  scope: ObservableScope;
  /**
   * Emits whenever the user wishes to show the modal.
   */
  show$: Observable<void>;
}

export function createVideoControlsModalViewModel({
  scope,
  show$,
}: Props): VideoControlsModalViewModel {
  const dismiss$ = new Subject<void>();
  return {
    open$: scope.behavior(
      merge(show$.pipe(map(() => true)), dismiss$.pipe(map(() => false))),
      false,
    ),
    dismiss: () => dismiss$.next(),
  };
}
