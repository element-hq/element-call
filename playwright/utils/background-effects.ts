/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, type Page } from "@playwright/test";

import {
  averageColour,
  cameraColour,
  type Colour,
  distance,
} from "./colour.ts";

export const RED: Colour = [255, 0, 0];

// Served by the dev server as a module of its own, and built into the entry
const SEGMENTER_SOURCE =
  /BackgroundEffectTransformer\.ts|\/assets\/index-[^/]*\.js/;
const BUILD_ON_THE_GPU = /await (\w+)\((["'`])GPU\2\)/;

/**
 * Makes the page segment on the CPU, by rewriting the app's choice as it is
 * served. A headless browser draws WebGL in software, where the first frame
 * through the model's GPU path freezes the page for seven seconds, on every
 * page anew; the CPU path takes under one. Call before the page loads.
 */
export async function segmentOnTheCpu(page: Page): Promise<void> {
  await page.route(SEGMENTER_SOURCE, async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    // Failing the request, and the test with it, beats a suite that is
    // silently slow again once the app's code no longer reads like this
    if (!BUILD_ON_THE_GPU.test(source)) return route.abort();
    await route.fulfill({
      response,
      body: source.replace(BUILD_ON_THE_GPU, 'await $1("CPU")'),
    });
  });
}

/** Chooses an effect in the lobby, and waits until the preview wears it. */
export async function chooseAndWear(
  page: Page,
  name: string,
): Promise<{ camera: Colour; picture: Colour }> {
  const preview = page.locator("video").first();
  const camera = await cameraColour(preview);
  await page.getByRole("button", { name: "Camera", exact: true }).click();
  const tile = page.getByRole("menuitemradio", { name });
  await tile.click();
  const picture = await averageColour(tile.locator("img"));
  await expect
    .poll(async () => distance(await averageColour(preview), picture), {
      timeout: 60_000,
    })
    .toBeLessThan(distance(camera, picture) / 2);
  await page.keyboard.press("Escape");
  return { camera, picture };
}

/** A solid red PNG, unlike the camera and the shipped pictures. */
export async function redImage(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "rgb(255, 0, 0)";
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  });
  return Buffer.from(dataUrl.split(",")[1], "base64");
}

/** Adds an image from the camera menu's add tile, leaving the menu open. */
export async function addImage(
  page: Page,
  image: Buffer,
  { name, type } = { name: "mine.png", type: "image/png" },
): Promise<void> {
  if (!(await page.getByRole("menu").isVisible()))
    await page.getByRole("button", { name: "Camera", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Add image" }).click();
  await (await chooser).setFiles({ name, mimeType: type, buffer: image });
}

/** Makes the pipeline's first build as slow as on the slower route. */
/** Answers how often it held the model back, which a check should see. */
export async function holdBackTheModel(page: Page): Promise<() => number> {
  let held = 0;
  // Routing bypasses the cache, so it waits.
  await page.route("**/*.tflite*", async (route) => {
    held += 1;
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    await route.continue();
  });
  return () => held;
}
