/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type FC, type ReactNode, useLayoutEffect, useState } from "react";
import { PortalRoot } from "@vector-im/compound-web";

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

  return (
    <PortalRoot root={root === null ? null : container}>
      <PortalElementProvider value={container}>
        {children}
      </PortalElementProvider>
    </PortalRoot>
  );
};
