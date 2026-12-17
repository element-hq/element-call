/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";

import { PreferencesModal } from "./PreferencesModal";
import { constant } from "./state/Behavior";

const meta = {
  component: PreferencesModal,
  tags: ["!autodocs"], // Modals don't fit well into a docs page
} satisfies Meta<typeof PreferencesModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    vm: {
      open$: constant(true),
      dismiss: fn(),
    },
  },
};
