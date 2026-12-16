/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type FC, type ReactNode, useEffect, useRef, useState } from "react";

import { useBehavior } from "../../src/useBehavior";
import { type LogOrigin, type ScenarioLog } from "../internal/log";
import styles from "./Devtools.module.css";

const origins: { origin: LogOrigin; label: string }[] = [
  { origin: "step", label: "Script steps" },
  { origin: "app", label: "The call" },
  { origin: "remote", label: "Others and servers" },
  { origin: "host", label: "Host bridge" },
];

/** Everything that changed the backend, oldest first; an entry opens to show its event. */
export const TimelineView: FC<{ log: ScenarioLog }> = ({ log }): ReactNode => {
  const entries = useBehavior(log.entries$);
  const [hidden, setHidden] = useState<ReadonlySet<LogOrigin>>(new Set());
  const [expanded, setExpanded] = useState<number | null>(null);

  // Follows the newest entry for as long as the pane is scrolled to its end
  const list = useRef<HTMLOListElement>(null);
  const following = useRef(true);
  useEffect(() => {
    const pane = list.current?.parentElement;
    if (!pane) return;
    let previousTop = pane.scrollTop;
    const onScroll = (): void => {
      // Only scrolling up stops it: an entry arriving between our scroll to
      // the end and its event also leaves the end out of view
      if (pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 24)
        following.current = true;
      else if (pane.scrollTop < previousTop) following.current = false;
      previousTop = pane.scrollTop;
    };
    pane.addEventListener("scroll", onScroll);
    // Docking elsewhere or resizing leaves the end out of view
    const observer = new ResizeObserver(() => {
      if (following.current) pane.scrollTop = pane.scrollHeight;
    });
    observer.observe(pane);
    return (): void => {
      pane.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, []);
  useEffect(() => {
    const pane = list.current?.parentElement;
    if (pane && following.current) pane.scrollTop = pane.scrollHeight;
  }, [entries.length]);

  const toggle = (origin: LogOrigin): void =>
    setHidden((previous) => {
      const next = new Set(previous);
      if (!next.delete(origin)) next.add(origin);
      return next;
    });

  return (
    <>
      <div className={styles.filters}>
        {origins.map(({ origin, label }) => (
          <label key={origin}>
            <input
              type="checkbox"
              checked={!hidden.has(origin)}
              onChange={() => toggle(origin)}
            />{" "}
            {label}
          </label>
        ))}
      </div>
      <ol ref={list} className={styles.entries}>
        {entries
          .filter((entry) => !hidden.has(entry.origin))
          .map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                className={styles.entry}
                data-origin={entry.origin}
                aria-expanded={
                  entry.detail === undefined ? undefined : expanded === entry.id
                }
                onClick={() =>
                  setExpanded(expanded === entry.id ? null : entry.id)
                }
              >
                <span className={styles.time}>
                  {(entry.at / 1000).toFixed(1)}
                </span>
                <span className={styles.origin} data-origin={entry.origin}>
                  {entry.origin === "step" ? "" : entry.origin}
                </span>
                <span>{entry.summary}</span>
              </button>
              {expanded === entry.id && entry.detail !== undefined && (
                <pre className={styles.detail}>
                  {JSON.stringify(entry.detail, null, 2)}
                </pre>
              )}
            </li>
          ))}
      </ol>
    </>
  );
};
