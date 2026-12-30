/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type FC,
  type ReactNode,
  useCallback,
  useEffect,
  useState,
} from "react";

import { callViews } from "./callViews";
import { useDevtoolsLayout } from "./devtools/useDevtoolsLayout";
import styles from "./index.module.css";
import { anEmptyCall } from "./internal/anEmptyCall";
import { type Scenario } from "./internal/scenario";
import { ScenarioRunner } from "./ScenarioRunner";
import { scenarios } from "./scenarios";

// A review tool: its text is plain English on purpose.

/**
 * The interactive scenarios app: pick a scenario and a call view, and the call
 * view is played on the scenario's mocked backend, in place of this page.
 */
export const InteractiveScenarios: FC = (): ReactNode => {
  const [selection, select] = useSelection();
  const [callViewId, setCallViewId] = useState(
    selection?.callViewId ?? callViews[0].id,
  );

  const scenario = [...scenarios, anEmptyCall].find(
    (s) => s.id === selection?.scenarioId,
  );
  const callView = callViews.find((v) => v.id === selection?.callViewId);
  const close = useCallback(() => select(null), [select]);
  // Shared with the devtools through storage: the runner reads it as it mounts
  const [layout, setLayout] = useDevtoolsLayout();
  if (scenario && callView)
    return (
      <ScenarioRunner
        // A fresh backend for every scenario and call view
        key={`${scenario.id}/${callView.id}`}
        scenario={scenario}
        callView={callView}
        params={selection?.params}
        onClose={close}
      />
    );

  return (
    <main className={`cpd-theme-dark ${styles.page}`}>
      <h1 className={styles.title}>Interactive scenarios</h1>
      <p className={styles.note}>
        Each scenario is a mocked backend: a Matrix room and an SFU in memory,
        with people who join, speak, share and drop out. The call view you pick
        runs on it unchanged, with the real MatrixRTC SDK in between.
      </p>

      <section aria-labelledby="call-view-heading">
        <h2 id="call-view-heading" className={styles.heading}>
          Call view
        </h2>
        <div className={styles.callViews} role="radiogroup">
          {callViews.map((view) => (
            <label key={view.id} className={styles.callView}>
              <input
                type="radio"
                name="callView"
                checked={view.id === callViewId}
                onChange={() => setCallViewId(view.id)}
              />
              <span className={styles.name}>{view.name}</span>
              <span className={styles.description}>{view.description}</span>
            </label>
          ))}
        </div>
      </section>

      <section aria-labelledby="camera-heading">
        <h2 id="camera-heading" className={styles.heading}>
          Your camera
        </h2>
        <label className={styles.callView}>
          <input
            type="checkbox"
            checked={layout.realCamera}
            onChange={(event) =>
              setLayout({ realCamera: event.target.checked })
            }
          />
          <span className={styles.name}>Real camera</span>
          <span className={styles.description}>
            Show this device's camera as yours, in place of the drawing. The
            devtools have the same switch.
          </span>
        </label>
      </section>

      <section aria-labelledby="scenarios-heading">
        <h2 id="scenarios-heading" className={styles.heading}>
          Scenarios
        </h2>
        <ul className={styles.scenarios}>
          {scenarios.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className={styles.scenario}
                onClick={() => select({ scenarioId: s.id, callViewId })}
              >
                <span className={styles.name}>{s.name}</span>
                <span className={styles.description}>{s.description}</span>
                <span className={styles.count}>
                  {s.actions.length} custom actions
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="devtools-heading" className={styles.explainer}>
        <h2 id="devtools-heading" className={styles.heading}>
          Devtools
        </h2>
        <p>
          Press <kbd>Ctrl</kbd> + <kbd>D</kbd> while a scenario plays to open or
          close the devtools. They dock to the bottom, left or right of the call
          like a browser's, or float, and resize by dragging their edge.
        </p>
        <dl className={styles.panes}>
          <dt>Custom actions</dt>
          <dd>
            What this scenario lets you make happen. Each button plays a small
            script on the backend, so you can watch how the call reacts.
          </dd>
          <dt>Timeline</dt>
          <dd>
            Everything that changed the backend, in order: what the call sent,
            what the other people and the servers did, and the steps of the
            scripts.
          </dd>
          <dt>State</dt>
          <dd>
            What the backend holds right now: the room, the call's members,
            sticky and delayed events, and everyone's media.
          </dd>
          <dt>Manual actions</dt>
          <dd>
            Every part of the backend by hand: join and leave as anyone, mute,
            speak, share, react, cut a connection.
          </dd>
        </dl>
      </section>
    </main>
  );
};

interface Selection {
  scenarioId: string;
  callViewId: string;
  /** Flags after a `?` in the hash, over the scenario's own `params`. */
  params?: Scenario["params"];
}

/** What is playing, kept in the URL hash so that a reload plays it again. */
function useSelection(): [Selection | null, (next: Selection | null) => void] {
  const [selection, setSelection] = useState(readSelection);
  useEffect(() => {
    const onHashChange = (): void => setSelection(readSelection());
    window.addEventListener("hashchange", onHashChange);
    return (): void => window.removeEventListener("hashchange", onHashChange);
  }, []);
  const select = useCallback((next: Selection | null) => {
    window.location.hash =
      next === null ? "" : `${next.scenarioId}/${next.callViewId}`;
  }, []);
  return [selection, select];
}

function readSelection(): Selection | null {
  const [path, query] = window.location.hash.slice(1).split("?");
  const [scenarioId, callViewId] = path.split("/");
  if (!scenarioId || !callViewId) return null;
  const flags = new URLSearchParams(query);
  return {
    scenarioId,
    callViewId,
    params: flags.has("lobby") ? { skipLobby: false } : undefined,
  };
}
