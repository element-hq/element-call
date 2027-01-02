/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { PortalRoot } from "@vector-im/compound-web";
import {
  type FC,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";

import { PortalElementProvider } from "../src/RootElementContext";

interface Props {
  root: HTMLElement | null | undefined;
  children: ReactNode;
}

/**
 * Where Compound floats the call's menus and tooltips: a container of Element
 * Call's own inside `root`, or inside the host document's body with no `root`.
 * With `null`, the root is not available yet: Compound gets `null` too and
 * floats nothing until it is.
 *
 * The container is marked `data-element-call-css` and carries the call's theme
 * and platform (see `useTheme`), so that Element Call's stylesheets reach what
 * floats out of its root just as they reach what stays inside. The value
 * "portal" is only a label, for tests and for reading the DOM: no stylesheet
 * selects it.
 */
export const CallPortalRoot: FC<Props> = ({ root, children }): ReactNode => {
  // One container for the call's lifetime, moved to wherever the root is.
  // What Compound has floated into it moves along, even into another
  // document such as a Picture-in-Picture window's; Compound itself leaves
  // what it floated where it was when its root changes.
  const [container] = useState(() => {
    const element = document.createElement("div");
    element.setAttribute("data-element-call-css", "portal");
    return element;
  });

  useLayoutEffect(() => {
    const parent = root === undefined ? document.body : root;
    // Left out of the document until the root is available
    if (parent === null) return;
    parent.append(container);
    return (): void => container.remove();
  }, [root, container]);

  useDismissMenusFromAnotherWindow(root, container);

  return (
    <PortalRoot root={root === null ? null : container}>
      <PortalElementProvider value={container}>
        {children}
      </PortalElementProvider>
    </PortalRoot>
  );
};

/**
 * Closes the call's open menu when the user presses outside it, where the root
 * is in another window than the one this code runs in.
 *
 * The menus tell a press outside from one inside by checking that its target
 * is a `Node`, against the `Node` of the window their code runs in. An element
 * of another window is never one, so they ignore every press there. They do
 * close on Escape, which is what this sends them instead.
 *
 * @param root - The host's element the container is in: tells which window
 * to listen for presses in.
 * @param container - The call's own element its menus float into: a press in
 * it is not outside, and it is what the Escape is sent to.
 */
function useDismissMenusFromAnotherWindow(
  root: HTMLElement | null | undefined,
  container: HTMLElement,
): void {
  useEffect(() => {
    const rootDocument = root?.ownerDocument;
    const rootWindow = rootDocument?.defaultView;
    if (!rootDocument || !rootWindow || rootDocument === document) return;

    const onPointerDown = (event: Event): void => {
      if (container.contains(event.target as Node | null)) return;
      if (container.querySelector('[role="menu"]') === null) return;
      // The menus capture keys on their document, so the key has to pass
      // through it, and the host's own capturing listeners there hear it too.
      // Sent to the container without bubbling, it reaches nothing else:
      // neither the call's shortcuts on its root nor a host listening for
      // keys that bubble up to the document.
      container.dispatchEvent(
        new rootWindow.KeyboardEvent("keydown", { key: "Escape" }),
      );
    };
    rootDocument.addEventListener("pointerdown", onPointerDown);
    return (): void =>
      rootDocument.removeEventListener("pointerdown", onPointerDown);
  }, [root, container]);
}
