/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type CombinedConnectionQuality } from "@element-hq/matrixrtc-sdk";
import {
  BehaviorSubject,
  combineLatest,
  concat,
  distinctUntilChanged,
  filter,
  first,
  map,
  merge,
  type Observable,
  of,
  repeat,
  scan,
  switchMap,
  take,
  timer,
} from "rxjs";

import { type Behavior, constant } from "../state/Behavior";
import { type CallViewModel } from "../state/CallViewModel/CallViewModel";
import { type ObservableScope } from "../state/ObservableScope";
import { type ViewModel } from "../state/ViewModel";
import { type PoorConnectionHintSnapshot } from "./PoorConnectionHint";

/** How long the hint stays up at least, once the connection turned poor. */
export const POOR_CONNECTION_HINT_MIN_MS = 10_000;

/**
 * Creates the ViewModel for the Poor connection hint: a pill that offers Low
 * bandwidth mode while the SFUs rate our connection poor.
 *
 * @param scope - ObservableScope that bounds the lifetime of derived behaviors.
 * @param vm - The part of the CallViewModel read here: our connection's
 *   rating, Low bandwidth mode, whether the call is a group call, and the
 *   layout.
 * @param enabled$ - The user's setting for the hint.
 * @param options - `showControls`: whether the call controls are shown. Where
 *   the host hides them, there is no hint.
 */
export function createPoorConnectionHintViewModel(
  scope: ObservableScope,
  vm: Pick<
    CallViewModel,
    | "allConnectionsQuality$"
    | "lowBandwidth$"
    | "setLowBandwidth"
    | "groupCall$"
    | "layout$"
    | "edgeToEdge$"
  >,
  enabled$: Behavior<boolean>,
  { showControls }: { showControls: boolean },
): ViewModel<PoorConnectionHintSnapshot> {
  const panelOpen$ = new BehaviorSubject(false);

  const allowed$ = combineLatest(
    [enabled$, vm.lowBandwidth$, vm.groupCall$],
    (enabled, lowBandwidth, groupCall) =>
      showControls && enabled && !lowBandwidth && groupCall,
  ).pipe(distinctUntilChanged());
  const state$ = scope.behavior(
    allowed$.pipe(
      switchMap((allowed) =>
        allowed
          ? hintStates$(vm.allConnectionsQuality$, panelOpen$)
          : of<HintState>("down"),
      ),
    ),
  );
  const up$ = state$.pipe(
    map((state) => state === "up" || state === "resumed"),
  );
  const shown$ = scope.behavior(
    combineLatest(
      [up$, vm.layout$, vm.edgeToEdge$],
      (up, layout, edgeToEdge) =>
        up &&
        layout.type !== "pip" &&
        !(layout.type === "spotlight-expanded" && edgeToEdge),
    ),
  );
  // The panel goes with the pill, and does not come back with it
  shown$
    .pipe(
      filter((shown) => !shown),
      scope.bind(),
    )
    .subscribe(() => panelOpen$.next(false));

  return {
    shown$,
    announcements$: scope.behavior(
      state$.pipe(
        filter((state) => state === "up"),
        scan((count) => count + 1, 0),
      ),
      0,
    ),
    panelOpen$: scope.behavior(panelOpen$),
    setPanelOpen$: constant((open: boolean): void => panelOpen$.next(open)),
    turnOnLowBandwidth$: constant((): void => {
      vm.setLowBandwidth(true);
      panelOpen$.next(false);
    }),
  };
}

/**
 * Where the hint stands: `up` when the connection turns poor, and `resumed`
 * when it is still poor once a connection is back from a drop; `paused` while
 * a connection is down; `down` otherwise.
 */
type HintState = "down" | "up" | "paused" | "resumed";

/**
 * The hint's states, for as long as it is allowed at all: up on the first Poor
 * or Lost; paused on "pending" at once, and down on a better rating once it
 * has been up for the minimum time with its panel closed. Then again.
 */
function hintStates$(
  quality$: Behavior<CombinedConnectionQuality>,
  panelOpen$: Behavior<boolean>,
): Observable<HintState> {
  const upUntilBetter$ = (state: "up" | "resumed"): Observable<HintState> =>
    concat(
      of(state),
      merge(
        quality$.pipe(
          filter((quality) => quality === "pending"),
          map(() => "paused" as const),
        ),
        timer(POOR_CONNECTION_HINT_MIN_MS).pipe(
          switchMap(() =>
            combineLatest([quality$, panelOpen$]).pipe(
              filter(([quality, open]) => !open && !isPoor(quality)),
            ),
          ),
          map(() => "down" as const),
        ),
      ).pipe(
        take(1),
        switchMap((end) => (end === "down" ? of(end) : paused$)),
      ),
    );
  // A drop does not end the poor connection: the rating after it says
  const paused$: Observable<HintState> = concat(
    of("paused" as const),
    quality$.pipe(
      first((quality) => quality !== "pending"),
      switchMap((quality) =>
        isPoor(quality) ? upUntilBetter$("resumed") : of("down" as const),
      ),
    ),
  );

  return concat(
    of<HintState>("down"),
    quality$.pipe(
      first(isPoor),
      switchMap(() => upUntilBetter$("up")),
      repeat(),
    ),
  );
}

function isPoor(quality: CombinedConnectionQuality): boolean {
  return quality === "poor" || quality === "lost";
}
