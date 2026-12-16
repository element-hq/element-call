/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type FC, type ReactNode, useState } from "react";

import { type ScenarioBackend } from "../internal/backend";
import {
  type CustomAction,
  playScript,
  type Scenario,
  type ScriptRun,
} from "../internal/scenario";
import styles from "./Devtools.module.css";

interface Props {
  scenario: Scenario;
  backend: ScenarioBackend;
  /** Aborts when the scenario is closed. */
  signal: AbortSignal;
}

/** The scenario's own actions: one button each, which plays its script on the backend. */
export const CustomActionsView: FC<Props> = ({
  scenario,
  backend,
  signal,
}): ReactNode => {
  const [running, setRunning] = useState<Record<string, ScriptRun>>({});

  const play = (action: CustomAction): void => {
    const run = playScript(action.label, action.run, backend, signal);
    setRunning((previous) => ({ ...previous, [action.id]: run }));
    void run.done.then(() =>
      setRunning((previous) => {
        // Unless it was started again in the meantime
        if (previous[action.id] !== run) return previous;
        const { [action.id]: _over, ...rest } = previous;
        return rest;
      }),
    );
  };

  if (scenario.actions.length === 0)
    return <p className={styles.empty}>This scenario has no custom actions.</p>;

  return (
    <ul className={styles.actions}>
      {scenario.actions.map((action) => {
        const run = running[action.id];
        return (
          <li key={action.id} className={styles.action}>
            <button
              type="button"
              className={styles.actionButton}
              data-running={run !== undefined}
              onClick={() => play(action)}
            >
              {action.label}
            </button>
            {run && (
              <button
                type="button"
                className={styles.actionButton}
                onClick={run.cancel}
              >
                Cancel
              </button>
            )}
            {action.description && (
              <span className={styles.hint}>{action.description}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
};
