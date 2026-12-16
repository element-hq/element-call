/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Form } from "@vector-im/compound-web";
import { type ComponentProps, type FC } from "react";

import { TranslatedError } from "../TranslatedError";

export interface ErrorMessageProps extends Omit<
  ComponentProps<typeof Form.ErrorMessage>,
  "children"
> {
  error: Error;
}

/**
 * An error message to display below a Radix form control. This is a thin
 * wrapper around Compound's {@link Form.ErrorMessage} component which
 * automatically handles {@link TranslatedError}.
 */
export const ErrorMessage: FC<ErrorMessageProps> = ({ error, ...props }) => (
  <Form.ErrorMessage {...props}>
    {error instanceof TranslatedError ? error.translatedMessage : error.message}
  </Form.ErrorMessage>
);
