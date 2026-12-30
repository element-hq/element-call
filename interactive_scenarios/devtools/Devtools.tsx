/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type CSSProperties,
  type FC,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useRef,
} from "react";

import { type ScenarioBackend } from "../internal/backend";
import { type Scenario } from "../internal/scenario";
import { CustomActionsView } from "./CustomActionsView";
import styles from "./Devtools.module.css";
import { ManualActionsView } from "./ManualActionsView";
import { StateView } from "./StateView";
import { TimelineView } from "./TimelineView";
import { type DevtoolsLayout, type Dock } from "./useDevtoolsLayout";

// A review tool: its text is plain English on purpose.

interface Props {
  scenario: Scenario;
  backend: ScenarioBackend;
  /** Aborts when the scenario is closed. */
  signal: AbortSignal;
  layout: DevtoolsLayout;
  onLayoutChange: (change: Partial<DevtoolsLayout>) => void;
}

const docks: { dock: Dock; label: string }[] = [
  { dock: "left", label: "Left" },
  { dock: "bottom", label: "Bottom" },
  { dock: "right", label: "Right" },
  { dock: "float", label: "Float" },
];

const MIN_SIZE = 160;
const KEYBOARD_STEP = 24;

/**
 * The panel beside the call: the scenario's custom actions, the timeline and
 * the state, all three at once, with the manual actions as a fourth pane on
 * request. Docked to an edge it is resized from the edge facing the call;
 * floating it is moved by its header and resized from its corner.
 */
export const Devtools: FC<Props> = ({
  scenario,
  backend,
  signal,
  layout,
  onLayoutChange,
}): ReactNode => {
  const { dock, size, position, manual, realCamera } = layout;
  const resize = useDrag(
    useCallback(
      (dx: number, dy: number, start: DevtoolsLayout) => {
        const delta = dock === "bottom" ? -dy : dock === "right" ? -dx : dx;
        onLayoutChange({ size: Math.max(MIN_SIZE, start.size + delta) });
      },
      [dock, onLayoutChange],
    ),
    layout,
  );
  const move = useDrag(
    useCallback(
      (dx: number, dy: number, start: DevtoolsLayout) =>
        onLayoutChange({
          position: {
            x: Math.max(0, start.position.x + dx),
            y: Math.max(0, start.position.y + dy),
          },
        }),
      [onLayoutChange],
    ),
    layout,
  );
  const onResizeKey = (event: KeyboardEvent): void => {
    const grow =
      dock === "bottom"
        ? "ArrowUp"
        : dock === "right"
          ? "ArrowLeft"
          : "ArrowRight";
    const shrink =
      dock === "bottom"
        ? "ArrowDown"
        : dock === "right"
          ? "ArrowRight"
          : "ArrowLeft";
    if (event.key === grow) onLayoutChange({ size: size + KEYBOARD_STEP });
    else if (event.key === shrink)
      onLayoutChange({ size: Math.max(MIN_SIZE, size - KEYBOARD_STEP) });
  };

  const style: CSSProperties =
    dock === "float"
      ? { insetInlineStart: position.x, insetBlockStart: position.y }
      : dock === "bottom"
        ? { blockSize: size }
        : { inlineSize: size };

  return (
    <aside
      className={styles.devtools}
      data-dock={dock}
      style={style}
      aria-label="Scenario devtools"
    >
      {dock !== "float" && (
        // A window splitter: focusable, and moved with the arrow keys
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        <div
          className={styles.resizer}
          role="separator"
          aria-label="Resize the devtools"
          aria-orientation={dock === "bottom" ? "horizontal" : "vertical"}
          aria-valuenow={size}
          aria-valuemin={MIN_SIZE}
          tabIndex={0}
          onPointerDown={resize}
          onKeyDown={onResizeKey}
        />
      )}
      <header
        className={styles.header}
        onPointerDown={dock === "float" ? move : undefined}
      >
        <span className={styles.title}>Devtools</span>
        <div className={styles.docks} role="group" aria-label="Dock side">
          {docks.map((option) => (
            <button
              key={option.dock}
              type="button"
              className={styles.toggle}
              aria-pressed={dock === option.dock}
              onClick={() => onLayoutChange({ dock: option.dock })}
            >
              {option.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={styles.toggle}
          aria-pressed={manual}
          onClick={() => onLayoutChange({ manual: !manual })}
        >
          Manual actions
        </button>
        <button
          type="button"
          className={styles.toggle}
          aria-pressed={realCamera}
          onClick={() => onLayoutChange({ realCamera: !realCamera })}
        >
          Real camera
        </button>
        <button
          type="button"
          className={styles.toggle}
          onClick={() => onLayoutChange({ open: false })}
        >
          Close
        </button>
      </header>
      <div className={styles.panes} data-manual={manual}>
        <Pane title="Custom actions" area="custom">
          <CustomActionsView
            scenario={scenario}
            backend={backend}
            signal={signal}
          />
        </Pane>
        <Pane title="Timeline" area="timeline">
          <TimelineView log={backend.log} />
        </Pane>
        <Pane title="State" area="state">
          <StateView backend={backend} />
        </Pane>
        {manual && (
          <Pane title="Manual actions" area="manual">
            <ManualActionsView backend={backend} />
          </Pane>
        )}
      </div>
    </aside>
  );
};

const Pane: FC<{ title: string; area: string; children: ReactNode }> = ({
  title,
  area,
  children,
}) => (
  <section
    className={styles.pane}
    style={{ gridArea: area }}
    aria-label={title}
  >
    <h2 className={styles.paneTitle}>{title}</h2>
    <div className={styles.paneBody}>{children}</div>
  </section>
);

/**
 * A pointer-down handler that reports how far the pointer has moved since,
 * along with the layout as it was when the drag began.
 */
function useDrag(
  onDrag: (dx: number, dy: number, start: DevtoolsLayout) => void,
  layout: DevtoolsLayout,
): (event: PointerEvent<HTMLElement>) => void {
  const latest = useRef(layout);
  latest.current = layout;
  return useCallback(
    (event) => {
      // A press on one of the header's buttons is not a drag
      if ((event.target as HTMLElement).closest("button")) return;
      event.preventDefault();
      const start = latest.current;
      const { clientX, clientY, pointerId } = event;
      const target = event.currentTarget;
      target.setPointerCapture(pointerId);
      const onMove = (move: globalThis.PointerEvent): void =>
        onDrag(move.clientX - clientX, move.clientY - clientY, start);
      const onUp = (): void => {
        target.removeEventListener("pointermove", onMove);
        target.removeEventListener("pointerup", onUp);
        target.removeEventListener("pointercancel", onUp);
      };
      target.addEventListener("pointermove", onMove);
      target.addEventListener("pointerup", onUp);
      target.addEventListener("pointercancel", onUp);
    },
    [onDrag],
  );
}
