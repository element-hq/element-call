/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import { type ReactNode } from "react";
import { Tooltip, TooltipProvider } from "@vector-im/compound-web";

import { CallPortalRoot } from "./CallPortalRoot";

// A button whose accessible name comes from its tooltip, as every icon button
// in the call does: the name is lost whenever the tooltip has nowhere to go.
const LabelledButton = (): ReactNode => (
  <TooltipProvider>
    <Tooltip label="Microphone">
      <button>🎤</button>
    </Tooltip>
  </TooltipProvider>
);

/** The container of Element Call's own that the button's tooltip floated into. */
const labelPortal = (): Element | null => {
  const button = screen.getByRole("button", { name: "Microphone" });
  return document
    .getElementById(button.getAttribute("aria-labelledby")!)!
    .closest('[data-element-call-css="portal"]');
};

test("floats into the host document with no root", () => {
  render(
    <CallPortalRoot root={undefined}>
      <LabelledButton />
    </CallPortalRoot>,
  );
  expect(labelPortal()?.parentElement).toBe(document.body);
});

test("floats into the root it is given", () => {
  const root = document.createElement("div");
  document.body.appendChild(root);
  render(
    <CallPortalRoot root={root}>
      <LabelledButton />
    </CallPortalRoot>,
  );
  // Into a container of Element Call's own, for its stylesheets to find
  expect(labelPortal()?.parentElement).toBe(root);
  root.remove();
});

test("moves what floated along when the root changes", () => {
  const first = document.createElement("div");
  const second = document.createElement("div");
  document.body.append(first, second);
  const { rerender, unmount } = render(
    <CallPortalRoot root={first}>
      <LabelledButton />
    </CallPortalRoot>,
  );
  rerender(
    <CallPortalRoot root={second}>
      <LabelledButton />
    </CallPortalRoot>,
  );
  expect(first.querySelector('[data-element-call-css="portal"]')).toBeNull();
  expect(labelPortal()?.parentElement).toBe(second);
  unmount();
  expect(second.querySelector('[data-element-call-css="portal"]')).toBeNull();
  first.remove();
  second.remove();
});

test("waits for a root that is not available yet", () => {
  // Floated content mounted off the page would not show up in the document,
  // so record every mount of the tooltip's content, wherever it happens
  const mounted: HTMLElement[] = [];
  const probe = (
    <span
      ref={(node) => {
        if (node) mounted.push(node);
      }}
    />
  );
  const button = (
    <TooltipProvider>
      <Tooltip label="Microphone" caption={probe}>
        <button>🎤</button>
      </Tooltip>
    </TooltipProvider>
  );
  const { rerender } = render(
    <CallPortalRoot root={null}>{button}</CallPortalRoot>,
  );
  expect(mounted).toEqual([]);
  expect(document.querySelector('[data-element-call-css="portal"]')).toBeNull();

  const root = document.createElement("div");
  document.body.appendChild(root);
  rerender(<CallPortalRoot root={root}>{button}</CallPortalRoot>);
  expect(mounted.at(-1)?.isConnected).toBe(true);
  expect(labelPortal()?.parentElement).toBe(root);
  root.remove();
});
