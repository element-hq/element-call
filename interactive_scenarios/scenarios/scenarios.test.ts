/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  createRTCSlot,
  E2eeType,
  MatrixRTCMode,
  ObservableScope,
} from "@element-hq/matrixrtc-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createScenarioBackend,
  type ScenarioBackend,
} from "../internal/backend";
import { playScript, type ScenarioScript } from "../internal/scenario";
import { scenarios } from "./index";

let scope: ObservableScope;
let backend: ScenarioBackend;
let controller: AbortController;

beforeEach(() => {
  vi.useFakeTimers();
  scope = new ObservableScope();
  backend = createScenarioBackend();
  controller = new AbortController();
});

afterEach(() => {
  controller.abort();
  scope.end();
  backend.dispose();
  vi.useRealTimers();
});

it("has a unique id per scenario and per action", () => {
  const ids = scenarios.map((scenario) => scenario.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const { actions } of scenarios) {
    const actionIds = actions.map((action) => action.id);
    expect(new Set(actionIds).size).toBe(actionIds.length);
  }
});

describe.each(scenarios)("$name", (scenario) => {
  beforeEach(async () => {
    scenario.setup?.(backend);
    // The call view's part: a real slot, joined
    createRTCSlot(scope, backend, {
      encryptionSystem: { kind: E2eeType.NONE },
    }).join({
      publish: [{ source: "microphone" }, { source: "camera" }],
      matrixRTCMode: MatrixRTCMode.Compatibility,
      mediaBackend: backend.mediaBackend.factory,
    });
    if (scenario.run) await play(scenario.name, scenario.run);
    else await vi.advanceTimersByTimeAsync(2000);
  });

  it("plays its opening to the end", () => {
    if (scenario.run) expect(lastStep()).toBe(`■ ${scenario.name}: done`);
  });

  it.each(scenario.actions)("plays the action: $label", async (action) => {
    await play(action.label, action.run);
    expect(lastStep()).toBe(`■ ${action.label}: done`);
  });

  it.each(scenario.actions)(
    "plays the action twice in a row: $label",
    async (action) => {
      await play(action.label, action.run);
      await play(action.label, action.run);
      expect(lastStep()).toBe(`■ ${action.label}: done`);
    },
  );
});

/** Plays a script to its end, however long it waits in between. */
async function play(label: string, script: ScenarioScript): Promise<void> {
  const { done } = playScript(label, script, backend, controller.signal);
  let over = false;
  void done.then(() => (over = true));
  for (let elapsed = 0; !over && elapsed < 120_000; elapsed += 500)
    await vi.advanceTimersByTimeAsync(500);
  expect(over).toBe(true);
}

function lastStep(): string | undefined {
  return backend.log.entries$.value.findLast((entry) => entry.origin === "step")
    ?.summary;
}
