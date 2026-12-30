/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createScenarioBackend, type ScenarioBackend } from "./backend";
import { person } from "./helper";
import { type Scenario } from "./scenario";
import { exposeTestHandle } from "./testHandle";

const alice = person("Alice");
const scenario: Scenario = {
  id: "alice-arrives",
  name: "Alice arrives",
  description: "",
  actions: [
    {
      id: "alice-joins",
      label: "Alice joins",
      run: ({ backend }) => backend.joinCall(alice),
    },
  ],
};

let backend: ScenarioBackend;
let controller: AbortController;
let hide: (() => void) | undefined;

beforeEach(() => {
  backend = createScenarioBackend();
  controller = new AbortController();
});

afterEach(() => {
  hide?.();
  hide = undefined;
  delete window.scenarioSetup;
  controller.abort();
  backend.dispose();
});

it("is on the window while the scenario plays, and gone afterwards", () => {
  hide = exposeTestHandle(scenario, backend, controller.signal);
  expect(window.scenario?.backend).toBe(backend);

  hide();
  expect(window.scenario).toBeUndefined();
});

it("plays a custom action to its end", async () => {
  hide = exposeTestHandle(scenario, backend, controller.signal);
  await window.scenario!.play("alice-joins");
  expect(backend.inCall()).toEqual([alice]);
});

it("refuses an action the scenario does not have", async () => {
  hide = exposeTestHandle(scenario, backend, controller.signal);
  await expect(window.scenario!.play("bob-joins")).rejects.toThrow(
    'Alice arrives has no action "bob-joins"',
  );
});

it("runs the setup a test left on the window", () => {
  window.scenarioSetup = vi.fn(({ backend, person }) =>
    backend.joinCall(person("Bob")),
  );
  hide = exposeTestHandle(scenario, backend, controller.signal);
  expect(window.scenarioSetup).toHaveBeenCalledOnce();
  expect(backend.inCall()).toEqual([person("Bob")]);
});
