/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { screen, userEvent } from "storybook/test";

import { ServiceInterruptions } from "./ServiceInterruptions";
import { constant } from "./state/Behavior";

const meta = {
  component: ServiceInterruptions,
} satisfies Meta<typeof ServiceInterruptions>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    vm: {
      unavailable$: constant([
        { name: "reactions" },
        { name: "encryption-keys" },
        { name: "screen-sharing" },
        { name: "local-media", severity: "warn" },
        { name: "remote-media", count: 2 },
      ]),
    },
  },
  play: async () => {
    await userEvent.click(
      screen.getByRole("button", { name: /Service interruptions/ }),
    );
  },
};
