/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { type User } from "matrix-js-sdk";
import { fn } from "storybook/test";

import { ProfileModal } from "./ProfileModal";
import { constant } from "./state/Behavior";

const meta = {
  component: ProfileModal,
  tags: ["!autodocs"], // Modals don't fit well into a docs page
} satisfies Meta<typeof ProfileModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    vm: {
      open$: constant(true),
      dismiss: fn(),
      client: {
        getUserId: () => "@alice:example.org",
        getUser: () =>
          ({
            rawDisplayName: "Alice",
            avatarUrl: undefined,
            on: fn(),
            off: fn(),
          }) satisfies Partial<User> as Partial<User> as User,
        setDisplayName: fn().mockResolvedValue(undefined),
        setAvatarUrl: fn().mockResolvedValue(undefined),
        uploadContent: fn().mockResolvedValue(undefined),
      },
      userId: "@alice:example.org",
    },
  },
};
