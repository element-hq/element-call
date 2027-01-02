/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { render, screen } from "@testing-library/react";
import {
  Menu,
  MenuItem,
  Tooltip,
  TooltipProvider,
} from "@vector-im/compound-web";
import { type ReactNode } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";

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

describe("with the root in another window", () => {
  let frame: HTMLIFrameElement | undefined;

  afterEach(() => {
    frame?.remove();
    frame = undefined;
  });

  test("closes the open menu on a press outside it", () => {
    const other = otherWindow();
    const onOpenChange = renderOpenMenu(other.document.body);
    expect(other.document.querySelector('[role="menu"]')).not.toBeNull();

    press(other, other.document.documentElement);

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test("keeps the menu open for a press inside it", () => {
    const other = otherWindow();
    const onOpenChange = renderOpenMenu(other.document.body);

    press(other, other.document.querySelector('[role="menu"]')!);

    expect(onOpenChange).not.toHaveBeenCalled();
  });

  test("keeps the key it closes the menu with from listeners for bubbling keys", () => {
    const other = otherWindow();
    const onCapture = vi.fn();
    const onBubble = vi.fn();
    other.document.addEventListener("keydown", onCapture, true);
    other.document.addEventListener("keydown", onBubble);
    other.document.body.addEventListener("keydown", onBubble);
    renderOpenMenu(other.document.body);

    press(other, other.document.documentElement);

    // An element for a target, as a real key press has
    expect(onCapture).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        key: "Escape",
        target: other.document.querySelector("[data-element-call-portal]"),
      }),
    );
    expect(onBubble).not.toHaveBeenCalled();
  });

  test("sends no key while no menu is open", () => {
    const other = otherWindow();
    const onKeyDown = vi.fn();
    other.document.addEventListener("keydown", onKeyDown, true);
    render(
      <CallPortalRoot root={other.document.body}>
        <LabelledButton />
      </CallPortalRoot>,
    );

    press(other, other.document.documentElement);

    expect(onKeyDown).not.toHaveBeenCalled();
  });

  test("stops listening once the root is back in this window", () => {
    const other = otherWindow();
    const onKeyDown = vi.fn();
    other.document.addEventListener("keydown", onKeyDown, true);
    const { rerender } = render(<OpenMenu root={other.document.body} />);

    rerender(<OpenMenu root={undefined} />);
    press(other, other.document.documentElement);

    expect(onKeyDown).not.toHaveBeenCalled();
  });

  /** A second window, with a document of its own. */
  function otherWindow(): Window & typeof globalThis {
    frame = document.createElement("iframe");
    document.body.appendChild(frame);
    return frame.contentWindow as Window & typeof globalThis;
  }

  function renderOpenMenu(root: HTMLElement): ReturnType<typeof vi.fn> {
    const onOpenChange = vi.fn();
    render(<OpenMenu root={root} onOpenChange={onOpenChange} />);
    return onOpenChange;
  }

  function press(view: Window & typeof globalThis, target: Element): void {
    target.dispatchEvent(new view.MouseEvent("pointerdown", { bubbles: true }));
  }
});

function OpenMenu({
  root,
  onOpenChange = (): void => {},
}: {
  root: HTMLElement | undefined;
  onOpenChange?: (open: boolean) => void;
}): ReactNode {
  return (
    <CallPortalRoot root={root}>
      <Menu
        title="Devices"
        open
        onOpenChange={onOpenChange}
        trigger={<button>Open</button>}
      >
        <MenuItem label="Camera" onSelect={() => {}} Icon={() => null} />
      </Menu>
    </CallPortalRoot>
  );
}
