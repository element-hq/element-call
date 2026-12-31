/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, test } from "@playwright/test";

import { widgetTest } from "../fixtures/widget-user.ts";
import {
  cancelButton,
  expectInboundVideo,
  expectNoInboundVideo,
  expectSpotlightLayout,
  recordPeerConnections,
  setLowBandwidthMode,
} from "../utils/low-bandwidth-mode.ts";
import { HOST1, TestHelpers } from "./test-helpers.ts";

widgetTest(
  "Low bandwidth mode in Element Web",
  async ({ addUser, browserName }) => {
    test.skip(
      browserName === "firefox",
      "Reads inbound video from Chromium's statistics, and shares a fake screen",
    );
    test.slow();

    const valere = await addUser("Valere", HOST1);
    const timo = await addUser("Timo", HOST1);
    await recordPeerConnections(valere.page.context());

    const callRoom = "LowBandwidthRoom";
    await TestHelpers.createRoom(callRoom, valere.page, [timo.mxId]);
    await TestHelpers.createRoom("Elsewhere", valere.page);
    await TestHelpers.acceptRoomInvite(callRoom, timo.page);
    await TestHelpers.switchToRoomNamed(valere.page, callRoom);

    await TestHelpers.startCallInCurrentRoom(valere.page, false);
    await TestHelpers.joinCallFromLobby(valere.page);
    await TestHelpers.joinCallInCurrentRoom(timo.page);

    const valereCall = valere.page
      .locator('iframe[title="Element Call"]')
      .contentFrame();
    const timoCall = timo.page
      .locator('iframe[title="Element Call"]')
      .contentFrame();
    await expect(valereCall.locator("video")).toHaveCount(2, {
      timeout: 15000,
    });

    // A share started before the mode stops when it comes on
    await valereCall.getByRole("switch", { name: "Share screen" }).click();
    await expect(
      timoCall.locator('video[data-source="screenShare"]'),
    ).toHaveCount(1, { timeout: 10000 });

    // Reached from the Video settings of the call's own footer
    await setLowBandwidthMode(valereCall, true);
    await expect(cancelButton(valereCall)).toBeVisible();
    await expect(
      valereCall.getByRole("switch", { name: "Share screen", checked: false }),
    ).toHaveAttribute("aria-disabled", "true");
    await expect(
      timoCall.locator('video[data-source="screenShare"]'),
    ).toHaveCount(0, { timeout: 10000 });
    await expectNoInboundVideo(valereCall);

    // Timo shares: Valere receives the share and sees it as usual
    await timoCall.getByRole("switch", { name: "Share screen" }).click();
    await expectSpotlightLayout(valereCall, 10000);
    await expect(
      valereCall.locator('video[data-source="screenShare"]'),
    ).toBeVisible();
    await expectInboundVideo(valereCall);

    // Element Web's PiP still shows the share, but has no room for the
    // indicator, which comes back with the full call view
    await TestHelpers.expandRoomList(valere.page);
    await TestHelpers.switchToRoomNamed(valere.page, "Elsewhere");
    await expect(valere.page.getByTestId("widget-pip-container")).toBeVisible();
    await expect(
      valereCall.locator('video[data-source="screenShare"]'),
    ).toBeVisible();
    await expect(cancelButton(valereCall)).toHaveCount(0);
    await TestHelpers.switchToRoomNamed(valere.page, callRoom);
    await expect(cancelButton(valereCall)).toBeVisible();
  },
);
