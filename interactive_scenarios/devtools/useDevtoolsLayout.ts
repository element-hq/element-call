/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { useCallback, useState } from "react";

/** Where the devtools sit: against an edge of the call, or floating over it. */
export type Dock = "bottom" | "left" | "right" | "float";

export interface DevtoolsLayout {
  open: boolean;
  dock: Dock;
  /** The docked panel's extent away from its edge, in pixels. */
  size: number;
  /** The floating panel's top left corner, in pixels from the workspace's. */
  position: { x: number; y: number };
  /** Whether the manual actions pane is shown beside the other three. */
  manual: boolean;
  /** Whether the local camera shows the device's own camera, not the drawing. */
  realCamera: boolean;
}

const STORAGE_KEY = "interactive-scenarios-devtools";

const defaultLayout: DevtoolsLayout = {
  open: true,
  dock: "bottom",
  size: 320,
  position: { x: 40, y: 40 },
  manual: false,
  realCamera: false,
};

/** The devtools' layout, remembered across scenarios and reloads. */
export function useDevtoolsLayout(): [
  DevtoolsLayout,
  (change: Partial<DevtoolsLayout>) => void,
] {
  const [layout, setLayout] = useState(readLayout);
  const change = useCallback((partial: Partial<DevtoolsLayout>) => {
    setLayout((previous) => {
      const next = { ...previous, ...partial };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Storage can be unavailable; the layout then lasts for the page
      }
      return next;
    });
  }, []);
  return [layout, change];
}

function readLayout(): DevtoolsLayout {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored !== null)
      return { ...defaultLayout, ...(JSON.parse(stored) as DevtoolsLayout) };
  } catch {
    // Unreadable or unavailable: start from the defaults
  }
  return defaultLayout;
}
