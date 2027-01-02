/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type UrlParams } from "../../src/UrlParams";
import { type ScenarioBackend } from "./backend";
import { createWait, ScenarioEnded } from "./helper";

/** What a scenario's scripts work with. */
export interface ScenarioContext {
  backend: ScenarioBackend;
  /** Pauses the script. Rejects once the scenario is closed, which ends the script. */
  wait(ms: number): Promise<void>;
  /** Names what happens next, as a line of its own in the timeline. */
  step(label: string): void;
}

export type ScenarioScript = (context: ScenarioContext) => Promise<void> | void;

/**
 * A sub-scenario the user starts from the devtools: a button under "Custom
 * actions" that plays `run` on the running backend.
 */
export interface CustomAction {
  id: string;
  /** The button's text. */
  label: string;
  /** What to watch for in the call while it plays. */
  description?: string;
  run: ScenarioScript;
}

/** One bullet of `scenarios.md`: a world for a call view to be tried in. */
export interface Scenario {
  id: string;
  /** The spec's wording. */
  name: string;
  description: string;
  /** How the call view is started, over the defaults of a call that is joined at once. */
  params?: Partial<UrlParams>;
  /** The world before the call view mounts: who is in the room, who is in the call. */
  setup?: (backend: ScenarioBackend) => void;
  /** What happens by itself once the call view is on screen. */
  run?: ScenarioScript;
  /** What the user can make happen, in the order the devtools list it. */
  actions: CustomAction[];
}

/** A script that is playing, or has played. */
export interface ScriptRun {
  /** Resolves when the script is over, whether it finished, failed or was cancelled. */
  done: Promise<void>;
  cancel(): void;
}

/**
 * Plays a script on the backend. Its steps and its end are written to the
 * log; `signal` or `cancel` stop it at its next `wait`.
 */
export function playScript(
  label: string,
  script: ScenarioScript,
  backend: ScenarioBackend,
  signal: AbortSignal,
): ScriptRun {
  const controller = new AbortController();
  const cancel = (): void => controller.abort();
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) cancel();

  const { log } = backend;
  log.add("step", "script", `▶ ${label}`);
  const done = (async (): Promise<void> => {
    try {
      await script({
        backend,
        wait: createWait(controller.signal),
        step: (step) => log.add("step", "script", step),
      });
      log.add("step", "script", `■ ${label}: done`);
    } catch (error) {
      if (error instanceof ScenarioEnded)
        log.add("step", "script", `■ ${label}: cancelled`);
      else log.add("step", "script", `■ ${label}: failed`, String(error));
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  })();
  return { done, cancel };
}
