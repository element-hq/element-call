/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { MediaConnectionState } from "@element-hq/matrixrtc-sdk";
import { type FC, type ReactNode, useState } from "react";

import { useBehavior } from "../../src/useBehavior";
import { type ScenarioBackend } from "../internal/backend";
import { identityOf, type Person, person } from "../internal/helper";
import { RESOLUTIONS } from "../internal/media/mockTracks";
import styles from "./Devtools.module.css";

interface ManualAction {
  label: string;
  run: (who: Person) => void;
}

/** Every part of the backend by hand, for whoever is picked at the top. */
export const ManualActionsView: FC<{ backend: ScenarioBackend }> = ({
  backend,
}): ReactNode => {
  // Read for the re-render it causes when someone new is in the room
  useBehavior(backend.matrix.revision$);
  const people = backend.people();
  const [selected, setSelected] = useState<string | null>(null);
  const who = people.find((p) => identityOf(p) === selected) ?? people.at(0);
  const [newName, setNewName] = useState("");

  const addPerson = (): void => {
    if (newName.trim() === "") return;
    const added = person(newName.trim());
    backend.addRoomMember(added);
    setSelected(identityOf(added));
    setNewName("");
  };

  return (
    <>
      <div className={styles.field}>
        <label htmlFor="manual-who">Who</label>
        <select
          id="manual-who"
          value={who ? identityOf(who) : ""}
          onChange={(event) => setSelected(event.target.value)}
        >
          {people.map((p) => (
            <option key={identityOf(p)} value={identityOf(p)}>
              {p.displayName}
            </option>
          ))}
        </select>
        <label htmlFor="manual-new">New</label>
        <input
          id="manual-new"
          type="text"
          placeholder="Name"
          value={newName}
          onChange={(event) => setNewName(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && addPerson()}
        />
        <button
          type="button"
          className={styles.actionButton}
          onClick={addPerson}
        >
          Add to room
        </button>
      </div>

      {who === undefined ? (
        <p className={styles.empty}>Add someone to the room to act as them.</p>
      ) : (
        personActions(backend).map(({ title, actions }) => (
          <Actions key={title} title={`${who.displayName}: ${title}`}>
            {actions.map(({ label, run }) => (
              <button
                key={label}
                type="button"
                className={styles.actionButton}
                onClick={() => run(who)}
              >
                {label}
              </button>
            ))}
          </Actions>
        ))
      )}

      {worldActions(backend).map(({ title, actions }) => (
        <Actions key={title} title={title}>
          {actions.map(({ label, run }) => (
            <button
              key={label}
              type="button"
              className={styles.actionButton}
              onClick={run}
            >
              {label}
            </button>
          ))}
        </Actions>
      ))}
    </>
  );
};

const Actions: FC<{ title: string; children: ReactNode }> = ({
  title,
  children,
}) => (
  <section className={styles.group}>
    <h3 className={styles.groupTitle}>{title}</h3>
    <div className={styles.buttons}>{children}</div>
  </section>
);

function personActions(
  backend: ScenarioBackend,
): { title: string; actions: ManualAction[] }[] {
  return [
    {
      title: "call",
      actions: [
        { label: "Join", run: (who) => backend.joinCall(who) },
        {
          label: "Join (sticky membership)",
          run: (who) => backend.joinCall(who, { mode: "sticky" }),
        },
        {
          label: "Join without media",
          run: (who) => void backend.sendRTCMembership(who),
        },
        { label: "Leave", run: backend.leaveCall },
        { label: "Crash (media only)", run: backend.vanish },
        { label: "Expire membership", run: backend.removeRTCMembership },
        { label: "Leave the room", run: backend.removeRoomMember },
      ],
    },
    {
      title: "media",
      actions: [
        { label: "Mute", run: (who) => backend.mute(who, "microphone", true) },
        {
          label: "Unmute",
          run: (who) => backend.mute(who, "microphone", false),
        },
        {
          label: "Camera off",
          run: (who) => backend.mute(who, "camera", true),
        },
        {
          label: "Camera on",
          run: (who) => backend.mute(who, "camera", false),
        },
        ...(["180p", "720p", "1080p", "portrait"] as const).map((size) => ({
          label: `Camera ${size}`,
          run: (who: Person): void =>
            backend.mediaBackend
              .remote(identityOf(who))
              .setResolution(RESOLUTIONS[size]),
        })),
        { label: "Speak", run: (who) => backend.setSpeaking(who, true) },
        {
          label: "Stop speaking",
          run: (who) => backend.setSpeaking(who, false),
        },
        { label: "Share screen", run: backend.startScreenShare },
        { label: "Stop sharing", run: backend.stopScreenShare },
        {
          label: "Undecryptable",
          run: (who) =>
            backend.mediaBackend
              .remote(identityOf(who))
              .failEncryption("MissingKey"),
        },
      ],
    },
    {
      title: "reactions",
      actions: [
        { label: "Raise hand", run: backend.raiseHand },
        { label: "Lower hand", run: backend.lowerHand },
        {
          label: "React 👍",
          run: (who) => backend.sendReaction(who, "👍", "thumbsup"),
        },
        {
          label: "React 🎉",
          run: (who) => backend.sendReaction(who, "🎉", "party"),
        },
        {
          label: "Ring me",
          run: (who) => void backend.sendCallNotification(who, "ring"),
        },
      ],
    },
  ];
}

function worldActions(
  backend: ScenarioBackend,
): { title: string; actions: { label: string; run: () => void }[] }[] {
  const { local } = backend.mediaBackend;
  return [
    {
      title: "My connection",
      actions: [
        { label: "Homeserver unreachable", run: backend.goOffline },
        { label: "Homeserver back", run: backend.comeOnline },
        {
          label: "Media drops for 5 s",
          run: () => backend.dropMediaConnection(5000),
        },
        {
          label: "Media reconnecting",
          run: () =>
            local.setConnectionState(MediaConnectionState.Reconnecting),
        },
        {
          label: "Media connected",
          run: () => local.setConnectionState(MediaConnectionState.Connected),
        },
        {
          label: "Media fails",
          run: () =>
            local.setConnectionState(
              new Error("The SFU closed the connection"),
            ),
        },
        { label: "I speak", run: () => local.setSpeaking(true) },
        { label: "I stop speaking", run: () => local.setSpeaking(false) },
      ],
    },
    {
      title: "Camera resolutions",
      actions: [
        {
          label: "All 180p",
          run: () => backend.mediaBackend.setResolutions([RESOLUTIONS["180p"]]),
        },
        {
          label: "All 720p",
          run: () => backend.mediaBackend.setResolutions([RESOLUTIONS["720p"]]),
        },
        {
          label: "All 1080p",
          run: () =>
            backend.mediaBackend.setResolutions([RESOLUTIONS["1080p"]]),
        },
        {
          label: "Mixed, with phones",
          run: () =>
            backend.mediaBackend.setResolutions([
              RESOLUTIONS["720p"],
              RESOLUTIONS.portrait,
              RESOLUTIONS["360p"],
              RESOLUTIONS["1080p"],
            ]),
        },
      ],
    },
    {
      title: "Room",
      actions: [
        { label: "Open the slot", run: () => backend.setSlotStatus("open") },
        { label: "Close the slot", run: () => backend.setSlotStatus("closed") },
        {
          label: "Rename the room",
          run: () =>
            backend.renameRoom(`Renamed at ${new Date().toLocaleTimeString()}`),
        },
      ],
    },
  ];
}
