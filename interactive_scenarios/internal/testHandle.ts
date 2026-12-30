/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type ScenarioBackend } from "./backend";
import { person } from "./helper";
import { playScript, type Scenario } from "./scenario";

/**
 * The scenario that is playing, as `window.scenario`: what an end-to-end test
 * drives the world around the call with, in place of the devtools.
 */
export interface ScenarioTestHandle {
  backend: ScenarioBackend;
  person: typeof person;
  /** Plays one of the scenario's custom actions; resolves when it is over. */
  play(actionId: string): Promise<void>;
}

declare global {
  interface Window {
    scenario?: ScenarioTestHandle;
    /**
     * Set by a test before the page loads: runs on the backend after the
     * scenario's own `setup`, before the call view mounts.
     */
    scenarioSetup?: (handle: ScenarioTestHandle) => void;
  }
}

/** Puts the handle on the window. Returns what takes it off again. */
export function exposeTestHandle(
  scenario: Scenario,
  backend: ScenarioBackend,
  signal: AbortSignal,
): () => void {
  const handle: ScenarioTestHandle = {
    backend,
    person,
    play: async (actionId) => {
      const action = scenario.actions.find(({ id }) => id === actionId);
      if (action === undefined)
        throw new Error(`${scenario.name} has no action "${actionId}"`);
      await playScript(action.label, action.run, backend, signal).done;
    },
  };
  window.scenario = handle;
  window.scenarioSetup?.(handle);
  return (): void => {
    if (window.scenario === handle) delete window.scenario;
  };
}
