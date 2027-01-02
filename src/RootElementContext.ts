/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { createContext, use } from "react";

/**
 * The element that Element Call treats as the root of its own interface.
 *
 * Element Call decorates this element with the theme, layout and background
 * attributes its stylesheets key off, and portals its modals into it. When
 * Element Call owns the page this is simply the document body; as a component
 * it is the container the host mounted it into, so that Element Call does not
 * reach outside its own subtree.
 *
 * The stylesheets find this element by its `data-element-call-css="root"`
 * attribute, which {@link useTheme} sets along with the platform and theme, so
 * they no longer depend on it being the body.
 *
 * What remains body-specific is the standalone page's own furniture: the
 * `body` rule in `index.css` still sets the page background and margin, and
 * `index.html` starts the body hidden with `no-theme` until the theme lands.
 * Neither applies when a host mounts Element Call into a container of its own.
 */
const RootElementContext = createContext<HTMLElement | null>(null);

/**
 * Supplies the element Element Call should confine itself to. The standalone
 * and widget builds need no provider, since for them that element is the body.
 */
export const RootElementProvider = RootElementContext.Provider;

/**
 * The element Element Call should decorate and portal into.
 *
 * Defaults to the document body, so that the standalone and widget builds work
 * without a provider.
 */
export const useRootElement = (): HTMLElement =>
  use(RootElementContext) ?? document.body;

const PortalElementContext = createContext<HTMLElement | null>(null);

/**
 * Supplies the container that Compound floats Element Call's menus and tooltips
 * into when that is outside the root: the component build's `CallPortalRoot`.
 */
export const PortalElementProvider = PortalElementContext.Provider;

/**
 * The container that Element Call's menus and tooltips float into, if it is
 * not the root's own document body. It gets the root's theme and platform, so
 * that what floats out of the root looks as it would inside.
 */
export const usePortalElement = (): HTMLElement | null =>
  use(PortalElementContext);
