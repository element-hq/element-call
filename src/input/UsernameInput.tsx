/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Form } from "@vector-im/compound-web";
import { type ComponentProps, type FC } from "react";
import useMeasure from "react-use-measure";

import { Config } from "../config/Config";
import styles from "./UsernameInput.module.css";

export interface UsernameInputProps extends ComponentProps<
  typeof Form.TextControl
> {
  /**
   * The name of the homeserver.
   * @default The default homeserver from the config.
   */
  serverName?: string;
}

/**
 * An input for a username on the configured default homeserver, for use in a
 * Radix form.
 */
export const UsernameInput: FC<UsernameInputProps> = ({
  serverName = Config.defaultServerName(),
  ...props
}) => {
  const [usernamePrefixRef, usernamePrefixBounds] = useMeasure();
  const [usernameSuffixRef, usernameSuffixBounds] = useMeasure();

  return (
    <div className={styles.username}>
      <span ref={usernamePrefixRef}>@</span>
      <Form.TextControl
        autoCorrect="off"
        autoCapitalize="none"
        {...props}
        style={{
          // Pad the input so that the prefix and suffix can be
          // positioned on top of it
          paddingInlineStart: usernamePrefixBounds.width,
          paddingInlineEnd: usernameSuffixBounds.width,
          ...props.style,
        }}
      />
      <span ref={usernameSuffixRef}>:{serverName}</span>
    </div>
  );
};
