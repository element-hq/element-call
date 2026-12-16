/*
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type FC, useState } from "react";
import { test, expect } from "vitest";
import { axe } from "vitest-axe";

import { type StarRating, StarRatingInput } from "./StarRatingInput";

test("StarRatingInput is accessible", async () => {
  const user = userEvent.setup();
  const TestComponent: FC = () => {
    const [value, setValue] = useState<StarRating | undefined>(undefined);
    return <StarRatingInput value={value} onChange={setValue} />;
  };
  const { container } = render(<TestComponent />);

  expect(await axe(container)).toHaveNoViolations();
  // Initially, nothing is checked
  expect(screen.queryByRole("radio", { checked: true })).toBe(null);
  // Change the rating to 4 stars
  await user.click(await screen.findByLabelText("4 stars"));
  screen.getByRole("radio", { name: "4 stars", checked: true });
});

test("StarRatingInput respects controlled value", () => {
  render(<StarRatingInput value={3} onChange={() => {}} />);
  screen.getByRole("radio", { name: "3 stars", checked: true });
});
