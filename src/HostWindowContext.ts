/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { createContext, use } from "react";

/**
 * A browser window with its globals, such as `ResizeObserver`.
 */
export type HostWindow = Window & typeof globalThis;

const HostWindowContext = createContext<HostWindow | null>(null);

/**
 * Supplies the window Element Call is drawn in, where that is not the window
 * its code runs in: a host can move the component's DOM into another window,
 * such as a Document Picture-in-Picture window.
 */
export const HostWindowProvider = HostWindowContext.Provider;

/**
 * The window Element Call is drawn in.
 *
 * Whatever follows the size of what is on screen takes its `ResizeObserver`,
 * its `resize` event and its dimensions from this window. An observer made in
 * another window reports only when that window draws a frame, which may be
 * late or never while it is idle or hidden.
 *
 * Defaults to the window the code runs in, so that the standalone and widget
 * builds work without a provider.
 */
export const useHostWindow = (): HostWindow => use(HostWindowContext) ?? window;
