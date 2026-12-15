/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type BrowserContext,
  expect,
  type FrameLocator,
  type Page,
} from "@playwright/test";

declare global {
  interface Window {
    peerConnections?: RTCPeerConnection[];
  }
}

/**
 * Keeps every peer connection the pages of `context` open, so that what
 * they receive can be read from the browser's own statistics. Install before
 * the call loads.
 */
export async function recordPeerConnections(
  context: BrowserContext,
): Promise<void> {
  await context.addInitScript(() => {
    const Original = window.RTCPeerConnection;
    window.peerConnections = [];
    window.RTCPeerConnection = class extends Original {
      public constructor(config?: RTCConfiguration) {
        super(config);
        window.peerConnections!.push(this);
      }
    };
  });
}

/** Bytes of video received so far, over every peer connection on the page. */
export async function inboundVideoBytes(
  target: Page | FrameLocator,
): Promise<number> {
  const read = async (): Promise<number> => {
    let bytes = 0;
    for (const connection of window.peerConnections ?? []) {
      if (connection.connectionState === "closed") continue;
      const report = await connection.getStats();
      report.forEach((stat: RTCInboundRtpStreamStats) => {
        if (stat.type === "inbound-rtp" && stat.kind === "video")
          bytes += stat.bytesReceived ?? 0;
      });
    }
    return bytes;
  };
  return "evaluate" in target
    ? target.evaluate(read)
    : target.locator(":root").evaluate(read);
}

/** The widths of the videos arriving now, over every peer connection on the page. */
export async function inboundVideoWidths(
  target: Page | FrameLocator,
): Promise<number[]> {
  const read = async (): Promise<number[]> => {
    const widths: number[] = [];
    for (const connection of window.peerConnections ?? []) {
      if (connection.connectionState === "closed") continue;
      const report = await connection.getStats();
      report.forEach((stat: RTCInboundRtpStreamStats) => {
        if (stat.type === "inbound-rtp" && stat.kind === "video")
          if (stat.frameWidth) widths.push(stat.frameWidth);
      });
    }
    return widths;
  };
  return "evaluate" in target
    ? target.evaluate(read)
    : target.locator(":root").evaluate(read);
}

/** Expects no video to arrive for `forMs`. */
export async function expectNoInboundVideo(
  target: Page | FrameLocator,
  forMs = 3000,
): Promise<void> {
  // What was in flight when the subscription ended may still land
  await new Promise((settled) => setTimeout(settled, 1000));
  const before = await inboundVideoBytes(target);
  await new Promise((settled) => setTimeout(settled, forMs));
  expect(await inboundVideoBytes(target)).toBe(before);
}

/** Expects video to be arriving, and returns how long it took to start. */
export async function expectInboundVideo(
  target: Page | FrameLocator,
): Promise<number> {
  const start = Date.now();
  const before = await inboundVideoBytes(target);
  await expect
    .poll(async () => inboundVideoBytes(target), { timeout: 20000 })
    .toBeGreaterThan(before);
  return Date.now() - start;
}

/** Expects the call to show the spotlight layout, as picked in the footer's view menu. */
export async function expectSpotlightLayout(
  target: Page | FrameLocator,
  timeout?: number,
): Promise<void> {
  await target.getByRole("button", { name: "Adjust view" }).click();
  await expect(
    target.getByRole("menuitemradio", { name: "Spotlight" }),
  ).toBeChecked({ timeout });
  await target.getByRole("menu").press("Escape");
}

/** Opens the settings on their Video tab. */
export async function openVideoSettings(
  target: Page | FrameLocator,
): Promise<void> {
  await target
    .getByRole("button", { name: "Settings" })
    .filter({ visible: true })
    .first()
    .click();
  await target.getByRole("tab", { name: "Video" }).click();
}

/** Turns Low bandwidth mode on or off from the call's Video settings. */
export async function setLowBandwidthMode(
  target: Page | FrameLocator,
  on: boolean,
): Promise<void> {
  await openVideoSettings(target);
  // By its role: the indicator shows the same text
  const toggle = target.getByRole("checkbox", { name: "Low bandwidth mode" });
  if (on) await toggle.check();
  else await toggle.uncheck();
  // A touchscreen shows the settings as a drawer, which has no close button
  const close = target.getByTestId("modal_close");
  if (await close.isVisible()) await close.click();
  else await toggle.press("Escape");
  await expect(target.getByRole("tab", { name: "Video" })).toHaveCount(0);
}

/** The indicator's way out of Low bandwidth mode. */
export function cancelButton(
  target: Page | FrameLocator,
): ReturnType<Page["getByRole"]> {
  return target.getByRole("button", { name: "Cancel Low bandwidth mode" });
}
