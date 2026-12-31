/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@vector-im/compound-web";
import { useRef, type FC } from "react";
import { BehaviorSubject } from "rxjs";
import { expect, test, vi } from "vitest";

import { PoorConnectionHint } from "./PoorConnectionHint";

test("poor connection hint opens panel and turns on low bandwidth mode", async () => {
  const user = userEvent.setup();
  const panelOpen$ = new BehaviorSubject(false);
  const turnOnLowBandwidth = vi.fn();

  const Test: FC = () => {
    // Disable the React Compiler to work around the following bug:
    // https://github.com/react/react/issues/34901
    "use no memo";
    const cancelRef = useRef<HTMLButtonElement | null>(null);
    return (
      <TooltipProvider>
        <PoorConnectionHint
          vm={{
            panelOpen$,
            setPanelOpen: (open) => panelOpen$.next(open),
            turnOnLowBandwidth,
          }}
          focusAfterTurnOn={cancelRef}
        />
        <button type="button" ref={cancelRef}>
          Cancel low bandwidth mode
        </button>
      </TooltipProvider>
    );
  };
  render(<Test />);

  await user.click(
    await screen.findByRole("button", { name: "Poor connection More info" }),
  );
  expect(panelOpen$.value).toBe(true);
  await user.click(
    await screen.findByRole("button", { name: "Low bandwidth mode" }),
  );
  expect(turnOnLowBandwidth).toHaveBeenCalled();

  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Cancel low bandwidth mode" }),
    ).toHaveFocus(),
  );
});
