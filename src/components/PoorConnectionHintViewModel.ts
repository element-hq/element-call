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
  switchMap,
  take,
  timer,
  skip,
} from "rxjs";

import { poorConnectionHint as poorConnectionHintSetting } from "../settings";
import { type Behavior } from "../state/Behavior";
import { type ObservableScope } from "../state/ObservableScope";

/** How long the hint stays up at least, once the connection turned poor. */
export const POOR_CONNECTION_HINT_MIN_MS = 10_000;

interface Props {
  scope: ObservableScope;
  allConnectionsQuality$: Behavior<CombinedConnectionQuality>;
  lowBandwidth$: Behavior<boolean>;
  setLowBandwidth: (enabled: boolean) => void;
  /**
   * Whether more than two people are in the call.
   */
  groupCall$: Behavior<boolean>;
  /**
   * Option to override the poor connection hint setting for testing.
   * @default {poorConnectionHintSetting.value$}
   */
  poorConnectionHintSetting$?: Behavior<boolean>;
}

/**
 * Poor connection hint: a toast that suggests low bandwidth mode when the
 * connection to certain SFUs is poor.
 */
export interface PoorConnectionHintViewModel {
  panelOpen$: Behavior<boolean>;
  setPanelOpen: (open: boolean) => void;
  /** The panel's button: turns Low bandwidth mode on. */
  turnOnLowBandwidth: () => void;
}

export function createPoorConnectionHintViewModel({
  scope,
  allConnectionsQuality$,
  lowBandwidth$,
  setLowBandwidth,
  groupCall$,
  poorConnectionHintSetting$ = poorConnectionHintSetting.value$,
}: Props): {
  vm$: Behavior<PoorConnectionHintViewModel | undefined>;
  announcements$: Observable<"poor_connection">;
} {
  const panelOpen$ = new BehaviorSubject(false);

  const allowed$ = combineLatest(
    [poorConnectionHintSetting$, lowBandwidth$, groupCall$],
    (setting, lowBandwidth, groupCall) => setting && !lowBandwidth && groupCall,
  ).pipe(distinctUntilChanged());
  const state$ = scope.behavior(
    allowed$.pipe(
      switchMap((allowed) =>
        allowed
          ? hintStates$(allConnectionsQuality$, panelOpen$)
          : of<HintState>("down"),
      ),
    ),
  );
  const show$ = state$.pipe(
    map((state) => state === "up" || state === "resumed"),
  );
  // The panel goes with the pill, and does not come back with it
  show$
    .pipe(
      filter((show) => !show),
      scope.bind(),
    )
    .subscribe(() => panelOpen$.next(false));

  return {
    vm$: scope.behavior(
      show$.pipe(
        map((shown) =>
          shown
            ? {
                panelOpen$,
                setPanelOpen: (open) => panelOpen$.next(open),
                turnOnLowBandwidth: (): void => {
                  setLowBandwidth(true);
                  panelOpen$.next(false);
                },
              }
            : undefined,
        ),
      ),
    ),
    announcements$: state$.pipe(
      skip(1), // Do not announce the initial state
      filter((state) => state === "up"),
      map(() => "poor_connection"),
    ),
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
