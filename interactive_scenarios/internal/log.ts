/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Behavior } from "@element-hq/matrixrtc-sdk";
import { BehaviorSubject } from "rxjs";

/**
 * Who caused an entry: the call under test, the rest of the world the backend
 * plays, the call's host, or a step of the scenario announcing itself.
 */
export type LogOrigin = "app" | "remote" | "host" | "step";

export interface LogEntry {
  id: number;
  /** Milliseconds since the scenario started. */
  at: number;
  origin: LogOrigin;
  /** What part of the backend it happened on, e.g. `state`, `sticky`, `media`. */
  kind: string;
  summary: string;
  /** The event or arguments behind the entry, shown when it is expanded. */
  detail?: unknown;
}

/** Everything that mutated the backend, in order: what the devtools timeline shows. */
export interface ScenarioLog {
  entries$: Behavior<LogEntry[]>;
  add(origin: LogOrigin, kind: string, summary: string, detail?: unknown): void;
}

export function createScenarioLog(): ScenarioLog {
  const startedAt = Date.now();
  const entries$ = new BehaviorSubject<LogEntry[]>([]);
  return {
    entries$,
    add(origin, kind, summary, detail): void {
      entries$.next([
        ...entries$.value,
        {
          id: entries$.value.length,
          at: Date.now() - startedAt,
          origin,
          kind,
          summary,
          detail,
        },
      ]);
    },
  };
}
