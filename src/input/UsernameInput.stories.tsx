/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { Meta, StoryObj } from "@storybook/react-vite";
import { Form } from "@vector-im/compound-web";

import { UsernameInput } from "./UsernameInput";

const meta = {
  component: UsernameInput,
  decorators: [
    (Story) => (
      <Form.Root>
        <Form.Field name="username">
          <Story />
        </Form.Field>
      </Form.Root>
    ),
  ],
} satisfies Meta<typeof UsernameInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    serverName: "example.org",
  },
};
