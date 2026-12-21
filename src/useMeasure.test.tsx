/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { act, render } from "@testing-library/react";
import { type ReactNode, useEffect } from "react";
import { beforeEach, describe, expect, it } from "vitest";

import { type HostWindow, HostWindowProvider } from "./HostWindowContext";
import { type Bounds, useMeasure } from "./useMeasure";

/** What the measured element reports: jsdom does no layout. */
let rect: { x: number; y: number; width: number; height: number };
/** The bounds the probe had at each commit, in order. */
let renders: Bounds[];

describe("useMeasure", () => {
  beforeEach(() => {
    rect = { x: 10, y: 20, width: 300, height: 200 };
    renders = [];
  });

  it("measures the element once it is observed", () => {
    const hostWindow = new FakeWindow();
    render(<Measured hostWindow={hostWindow} />);

    expect(renders[0]).toMatchObject({ width: 0, height: 0 });
    expect(hostWindow.observers).toHaveLength(1);
    expect(renders.at(-1)).toEqual({
      x: 10,
      y: 20,
      width: 300,
      height: 200,
      top: 20,
      right: 310,
      bottom: 220,
      left: 10,
    });
  });

  it("follows the element as it is resized", () => {
    const hostWindow = new FakeWindow();
    render(<Measured hostWindow={hostWindow} />);

    rect = { ...rect, width: 500 };
    act(() => hostWindow.observers[0].fire());

    expect(renders.at(-1)).toMatchObject({ width: 500, right: 510 });
  });

  it("measures again when the window is resized", () => {
    const hostWindow = new FakeWindow();
    render(<Measured hostWindow={hostWindow} />);

    rect = { ...rect, y: 60 };
    act(() => {
      hostWindow.dispatchEvent(new Event("resize"));
    });

    expect(renders.at(-1)).toMatchObject({ top: 60, bottom: 260 });
  });

  it("does not render again for a report that changes nothing", () => {
    const hostWindow = new FakeWindow();
    render(<Measured hostWindow={hostWindow} />);
    const count = renders.length;

    act(() => hostWindow.observers[0].fire());

    expect(renders).toHaveLength(count);
  });

  it("moves its observer to the window the element moved to", () => {
    const first = new FakeWindow();
    const second = new FakeWindow();
    const { rerender } = render(<Measured hostWindow={first} />);

    rerender(<Measured hostWindow={second} />);

    expect(first.observers[0].disconnected).toBe(true);
    expect(second.observers).toHaveLength(1);
    // The first window no longer has a say
    rect = { ...rect, width: 640 };
    act(() => {
      first.dispatchEvent(new Event("resize"));
    });
    expect(renders.at(-1)).toMatchObject({ width: 300 });
    act(() => second.observers[0].fire());
    expect(renders.at(-1)).toMatchObject({ width: 640 });
  });

  it("stops observing when unmounted", () => {
    const hostWindow = new FakeWindow();
    const { unmount } = render(<Measured hostWindow={hostWindow} />);

    unmount();

    expect(hostWindow.observers[0].disconnected).toBe(true);
  });
});

function Measured({ hostWindow }: { hostWindow: FakeWindow }): ReactNode {
  return (
    <HostWindowProvider value={hostWindow as unknown as HostWindow}>
      <Probe />
    </HostWindowProvider>
  );
}

function Probe(): ReactNode {
  const [ref, bounds] = useMeasure();
  // No dependencies, so that it runs once per commit
  useEffect(() => {
    renders.push(bounds);
  });
  return (
    <div
      ref={(element) => {
        if (element !== null)
          element.getBoundingClientRect = (): DOMRect =>
            ({
              ...rect,
              top: rect.y,
              left: rect.x,
              right: rect.x + rect.width,
              bottom: rect.y + rect.height,
            }) as DOMRect;
        ref(element);
      }}
    />
  );
}

/**
 * As much of a window as measuring needs: its `resize` event and a
 * ResizeObserver whose reports the test triggers itself.
 */
class FakeWindow extends EventTarget {
  public observers: FakeResizeObserver[] = [];

  public ResizeObserver = ((): typeof ResizeObserver => {
    const observers = this.observers;
    return class extends FakeResizeObserver {
      public constructor(callback: ResizeObserverCallback) {
        super(callback);
        observers.push(this);
      }
    } as unknown as typeof ResizeObserver;
  })();
}

class FakeResizeObserver {
  public disconnected = false;

  public constructor(private readonly callback: ResizeObserverCallback) {}

  public observe(): void {
    // Real observers report once when observation starts
    this.fire();
  }

  public unobserve(): void {}

  public disconnect(): void {
    this.disconnected = true;
  }

  public fire(): void {
    if (!this.disconnected)
      this.callback([], this as unknown as ResizeObserver);
  }
}
