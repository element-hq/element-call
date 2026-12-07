/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, test } from "@playwright/test";

import { widgetTest } from "../fixtures/widget-user.ts";
import { TestHelpers } from "./test-helpers.ts";


widgetTest.skip(
  ({ browserName }) => browserName === "firefox",
  "This test is not working on firefox, after hangup brooks is locked in a strange state with a blank widget",
);

// Regression test for matrix-js-sdk#5759: after joining without a delayed leave event, the
// membership manager must not send one again (a second 403 there ends in "Connection lost").
widgetTest(
  "Stays in the call when the homeserver has delayed events disabled",
  async ({ asWidget }) => {
    test.slow();
    const { brooks } = asWidget;

    // Answer every delayed send the way a homeserver with delayed events disabled does (e.g.
    // matrix.org). Rather than run a separate Synapse without `max_event_delay_duration`, we fake
    // its response: the host page makes the request on the widget's behalf, so the widget gets
    // the 403 exactly as it would from such a server.
    let delayedSends = 0;
    await brooks.page.route(
      (url) => url.searchParams.has("org.matrix.msc4140.delay"),
      async (route) => {
        delayedSends++;
        await route.fulfill({
          status: 403,
          json: {
            errcode: "M_FORBIDDEN",
            error: "Sending delayed events is disabled on this homeserver",
          },
        });
      },
    );

    await TestHelpers.startCallInCurrentRoom(brooks.page);
    await TestHelpers.joinCallFromLobby(brooks.page);

    const widget = brooks.page
      .locator('iframe[title="Element Call"]')
      .contentFrame();
    await expect(
      widget.getByRole("button", { name: "End call" }),
    ).toBeVisible();

    // Without the fix the call fails within a second of joining
    await brooks.page.waitForTimeout(5000);
    await expect(
      widget.getByRole("heading", { name: "Connection lost" }),
    ).not.toBeVisible();
    await expect(
      widget.getByRole("button", { name: "End call" }),
    ).toBeVisible();
    // The join tried a delayed leave event once and went ahead without it
    expect(delayedSends).toBe(1);

    await widget.getByTestId("incall_leave").click();
    await expect(brooks.page.locator(".mx_BasicMessageComposer")).toBeVisible({
      timeout: 10000,
    });
  },
);
