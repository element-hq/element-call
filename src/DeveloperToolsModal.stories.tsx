/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";

import { DeveloperToolsModal } from "./DeveloperToolsModal";
import { constant } from "./state/Behavior";

const meta = {
  component: DeveloperToolsModal,
  tags: ["!autodocs"], // Modals don't fit well into a docs page
} satisfies Meta<typeof DeveloperToolsModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    vm: {
      open$: constant(true),
      dismiss: fn(),
      roomId: "!room:example.org",
      hostname: "call.element.io",
      version: "v1.0.0",
      client: {
        doesServerSupportUnstableFeature: async () => Promise.resolve(true),
        getCrypto: fn(),
        getUserId: () => "@alice:example.org",
        getDeviceId: () => "AAAA",
        getDomain: () => "example.org",
        getLivekitToken: fn(),
        getOpenIdToken: fn(),
      },
      mediaConnections$: constant(undefined),
      keyRotation$: constant(undefined),
    },
  },
};
