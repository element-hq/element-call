/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@testing-library/react";
import { Form } from "@vector-im/compound-web";
import type { TFunction, TOptions } from "i18next";
import { expect, test } from "vitest";

import { translatedError } from "../TranslatedError";
import { ErrorMessage } from "./ErrorMessage";

test("ErrorMessage shows an Error", () => {
  render(
    <Form.Root onSubmit={(e) => e.preventDefault()}>
      <Form.Field name="error">
        <ErrorMessage error={new Error("Image is too large")} />
      </Form.Field>
    </Form.Root>,
  );
  screen.getByText("Image is too large");
});

test("ErrorMessage shows a TranslatedError", () => {
  const t = ((_key: string, options?: TOptions) =>
    options?.lng === "en"
      ? "Image is too large"
      : "Duı sao fúaq ꝡo") as TFunction<"app", undefined>;
  render(
    <Form.Root onSubmit={(e) => e.preventDefault()}>
      <Form.Field name="error">
        <ErrorMessage error={translatedError("recaptcha_dismissed", t)} />
      </Form.Field>
    </Form.Root>,
  );
  // Should show translated message only
  screen.getByText("Duı sao fúaq ꝡo");
  expect(screen.queryByText("Image is too large")).toBe(null);
});
