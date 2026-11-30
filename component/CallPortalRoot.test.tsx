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

/** The element that the button's tooltip label was floated into. */
const labelParent = (): HTMLElement | null => {
  const button = screen.getByRole("button", { name: "Microphone" });
  return document.getElementById(button.getAttribute("aria-labelledby")!)!
    .parentElement;
};

/** The container of Element Call's own that the tooltip floated into. */
const portalOf = (element: HTMLElement | null): Element | null =>
  element?.closest("[data-element-call-portal]") ?? null;

test("floats into the host document with no root", () => {
  render(
    <CallPortalRoot root={undefined}>
      <LabelledButton />
    </CallPortalRoot>,
  );
  expect(portalOf(labelParent())?.parentElement).toBe(document.body);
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
  expect(portalOf(labelParent())?.parentElement).toBe(root);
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
  expect(first.querySelector("[data-element-call-portal]")).toBeNull();
  expect(portalOf(labelParent())?.parentElement).toBe(second);
  unmount();
  expect(second.querySelector("[data-element-call-portal]")).toBeNull();
  first.remove();
  second.remove();
});

test("waits for a root that is not available yet", () => {
  render(
    <CallPortalRoot root={null}>
      <LabelledButton />
    </CallPortalRoot>,
  );
  expect(screen.queryByRole("button", { name: "Microphone" })).toBeNull();
});
