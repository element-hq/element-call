/*
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type Room } from "matrix-js-sdk";
import { BrowserRouter } from "react-router-dom";
import { expect, test, vi } from "vitest";
import { axe } from "vitest-axe";

import { InviteModal } from "./InviteModal";

// Used by copy-to-clipboard
window.prompt = (): null => null;

test("InviteModal is accessible", async () => {
  const user = userEvent.setup();
  const room = {
    roomId: "!a:example.org",
    name: "Mission Control",
    hasEncryptionStateEvent: () => false,
  } as unknown as Room;
  const onDismiss = vi.fn();
  const { container } = render(
    <InviteModal room={room} open={true} onDismiss={onDismiss} />,
    { wrapper: BrowserRouter },
  );

  expect(await axe(container)).toHaveNoViolations();
  await user.click(screen.getByRole("button", { name: "Copy link" }));
  expect(onDismiss).toBeCalled();
});
