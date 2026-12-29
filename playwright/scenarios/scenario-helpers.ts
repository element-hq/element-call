/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, type Page } from "@playwright/test";

import { type JoinCallOptions } from "../../interactive_scenarios/internal/backend.ts";
import { type ScenarioTestHandle } from "../../interactive_scenarios/internal/testHandle.ts";
import { segmentOnTheCpu } from "../utils/background-effects.ts";

/**
 * Where `pnpm scenarios` serves (see vite-scenarios.config.ts). Another
 * checkout's server on that port would be reused as if it were this one's:
 * `SCENARIOS_URL` points the specs at a server started elsewhere.
 */
export const SCENARIOS_URL =
  process.env.SCENARIOS_URL ?? "http://localhost:3004";

/** The scenario with nobody else in the call and nothing scripted. */
export const AN_EMPTY_CALL = "an-empty-call";

interface OpenOptions {
  /** Start in the lobby, as the standalone app does, and not in the call. */
  lobby?: boolean;
  /**
   * The world before the call view mounts, after the scenario's own setup.
   * It runs in the page: it sees its argument and nothing of the test.
   */
  setup?: (handle: ScenarioTestHandle) => void;
}

/**
 * Opens a scenario on the Element Call view and waits for the lobby, or
 * without `lobby` for the call.
 */
async function open(
  page: Page,
  scenarioId: string,
  { lobby = false, setup }: OpenOptions = {},
): Promise<void> {
  // The devtools would share the page with the call: closed, the call has it
  // to itself, as in the app
  await page.addInitScript(
    (layout) => localStorage.setItem("interactive-scenarios-devtools", layout),
    JSON.stringify({ open: false }),
  );
  await segmentOnTheCpu(page);
  if (setup) await page.addInitScript(`window.scenarioSetup = ${setup}`);
  await page.goto(`/#${scenarioId}/element-call${lobby ? "?lobby" : ""}`);
  // The camera can take seconds to open while the page of the test before,
  // in the same browser, is still letting go of it
  await expect(
    page.getByTestId(lobby ? "lobby_joinCall" : "incall_leave"),
  ).toBeVisible({ timeout: 15_000 });
}

/** Plays one of the scenario's custom actions to its end. */
async function play(page: Page, actionId: string): Promise<void> {
  await page.evaluate(async (id) => window.scenario!.play(id), actionId);
}

/** Starts a custom action and returns while it is still playing. */
async function start(page: Page, actionId: string): Promise<void> {
  await page.evaluate((id) => void window.scenario!.play(id), actionId);
}

/** Someone joins the call from another client. */
async function joinCall(
  page: Page,
  name: string,
  options: JoinCallOptions = {},
): Promise<void> {
  await page.evaluate(
    ({ name, options }) => {
      const { backend, person } = window.scenario!;
      backend.joinCall(person(name), options);
    },
    { name, options },
  );
}

/** What the call and the world around it did so far, oldest first. */
async function logged(
  page: Page,
): Promise<{ origin: string; kind: string; summary: string }[]> {
  return page.evaluate(() =>
    window.scenario!.backend.log.entries$.value.map(
      ({ origin, kind, summary }) => ({ origin, kind, summary }),
    ),
  );
}

/**
 * Expect a certain number of video tiles to be present, with nobody waiting
 * for media and every video visible.
 */
async function expectVideoTilesCount(page: Page, count: number): Promise<void> {
  await expect(page.getByTestId("videoTile")).toHaveCount(count);
  await expect(page.getByTestId("interruption_spinner")).not.toBeVisible();
  await expect(page.locator("video").filter({ visible: true })).toHaveCount(
    count,
  );
}

export const ScenarioHelpers = {
  open,
  play,
  start,
  joinCall,
  logged,
  expectVideoTilesCount,
};
