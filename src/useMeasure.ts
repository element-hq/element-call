/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { useEffect, useState } from "react";

import { useHostWindow } from "./HostWindowContext";

/**
 * Where an element is within its window's viewport, and how large.
 */
export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const NO_BOUNDS: Bounds = Object.freeze({
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
});

/**
 * Measures an element: a ref to attach to it, and its bounds, which follow the
 * element as it and its window are resized. The bounds are all zero until the
 * element has been measured.
 *
 * Observes from the window Element Call is drawn in (see {@link useHostWindow})
 * and starts over when that changes.
 */
export function useMeasure(): [
  ref: (element: HTMLElement | SVGElement | null) => void,
  bounds: Bounds,
] {
  const hostWindow = useHostWindow();
  const [element, setElement] = useState<HTMLElement | SVGElement | null>(null);
  const [bounds, setBounds] = useState(NO_BOUNDS);

  useEffect(() => {
    if (element === null) return;
    const measure = (): void => {
      const { x, y, width, height, top, right, bottom, left } =
        element.getBoundingClientRect();
      const measured = { x, y, width, height, top, right, bottom, left };
      setBounds((previous) =>
        sameBounds(previous, measured) ? previous : Object.freeze(measured),
      );
    };
    // Reports once when observation starts, which is the first measurement
    const observer = new hostWindow.ResizeObserver(measure);
    observer.observe(element);
    // A window resize can move the element without resizing it
    hostWindow.addEventListener("resize", measure);
    return (): void => {
      observer.disconnect();
      hostWindow.removeEventListener("resize", measure);
    };
  }, [element, hostWindow]);

  return [setElement, bounds];
}

function sameBounds(a: Bounds, b: Bounds): boolean {
  return (
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height &&
    a.top === b.top &&
    a.right === b.right &&
    a.bottom === b.bottom &&
    a.left === b.left
  );
}
