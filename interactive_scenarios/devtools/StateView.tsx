/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MatrixEvent } from "matrix-js-sdk";
import { EventType } from "matrix-js-sdk/lib/@types/event";
import { type FC, type ReactNode, useEffect, useState } from "react";

import { useBehavior } from "../../src/useBehavior";
import { type ScenarioBackend } from "../internal/backend";
import { type TrackInfo } from "../internal/media/MockLivekitMediaBackend";
import styles from "./Devtools.module.css";

/** What the backend holds right now: the homeserver's side, then the SFU's. */
export const StateView: FC<{ backend: ScenarioBackend }> = ({
  backend,
}): ReactNode => {
  // Read for the re-render they cause: the snapshots below are taken anew
  useBehavior(backend.matrix.revision$);
  useBehavior(backend.mediaBackend.revision$);
  const matrix = backend.matrix.snapshot();
  const media = backend.mediaBackend.snapshot();
  const now = useNow(matrix.delayed.length > 0);

  const memberships = [
    ...matrix.state.filter(
      (event) =>
        event.getType() === EventType.GroupCallMemberPrefix &&
        Object.keys(event.getContent()).length > 0,
    ),
    ...matrix.sticky.filter(
      (event) =>
        event.getType() === EventType.RTCMembershipStable &&
        event.getContent().member?.membership === "join",
    ),
  ];

  return (
    <>
      <Group title="Homeserver">
        <li className={styles.row}>
          <Tag on={matrix.syncState === "SYNCING"} bad={matrix.offline}>
            sync {matrix.syncState.toLowerCase()}
          </Tag>
          {matrix.offline && <Tag bad>requests fail</Tag>}
          <span>
            {matrix.roomName}, {matrix.timelineLength} events
          </span>
        </li>
      </Group>

      <Group title={`Room members (${matrix.members.length})`}>
        {matrix.members.map((member) => (
          <li key={member.userId} className={styles.row}>
            <span>{member.displayName}</span>
            <Tag on={member.membership === "join"}>{member.membership}</Tag>
          </li>
        ))}
      </Group>

      <Group title={`Call memberships (${memberships.length})`}>
        {memberships.map((event) => (
          <li key={event.getId()} className={styles.row}>
            <span>{event.getSender()}</span>
            <Tag>{membershipKind(event)}</Tag>
          </li>
        ))}
      </Group>

      <Group title={`Delayed events (${matrix.delayed.length})`}>
        {matrix.delayed.map((delayed) => (
          <li key={delayed.delayId} className={styles.row}>
            <span>{delayed.type}</span>
            <Tag>
              in {Math.max(0, Math.ceil((delayed.dueAt - now) / 1000))} s
            </Tag>
            <button
              type="button"
              className={styles.actionButton}
              onClick={() => backend.matrix.fireDelayedEvent(delayed.delayId)}
            >
              Send now
            </button>
          </li>
        ))}
      </Group>

      <Group title={`Sticky events (${matrix.sticky.length})`}>
        {matrix.sticky.map((event) => (
          <li key={event.getId()} className={styles.row}>
            <span>{event.getType()}</span>
            <span>{event.getSender()}</span>
            <button
              type="button"
              className={styles.actionButton}
              onClick={() => backend.matrix.expireStickyEvent(event.getId()!)}
            >
              Expire
            </button>
          </li>
        ))}
      </Group>

      <Group title="My media">
        <li className={styles.row}>
          <Tag
            on={media.local.connectionState === "connected"}
            bad={media.local.connectionState.startsWith("failed")}
          >
            {media.local.connectionState}
          </Tag>
          <Tag on={media.local.publishing}>
            {media.local.publishing ? "upstream on" : "upstream paused"}
          </Tag>
        </li>
        <Tracks tracks={media.local.tracks} />
      </Group>

      <Group title={`Others' media (${media.remotes.length})`}>
        {media.remotes.map((remote) => (
          <li key={remote.identity}>
            <ul className={styles.rows}>
              <li className={styles.row}>
                <span>{remote.label}</span>
              </li>
              <Tracks tracks={remote.tracks} />
            </ul>
          </li>
        ))}
      </Group>

      <Group title={`SFU connections (${media.connections.length})`}>
        {media.connections.map(({ transport, state }) => (
          <li key={transportLabel(transport)} className={styles.row}>
            <span>{transportLabel(transport)}</span>
            <Tag on={state === "connected"}>{state}</Tag>
          </li>
        ))}
      </Group>
    </>
  );
};

const Group: FC<{ title: string; children: ReactNode }> = ({
  title,
  children,
}) => (
  <section className={styles.group}>
    <h3 className={styles.groupTitle}>{title}</h3>
    <ul className={styles.rows}>{children}</ul>
  </section>
);

const Tag: FC<{ on?: boolean; bad?: boolean; children: ReactNode }> = ({
  on = false,
  bad = false,
  children,
}) => (
  <span className={styles.tag} data-on={on} data-bad={bad}>
    {children}
  </span>
);

const Tracks: FC<{ tracks: TrackInfo[] | null }> = ({ tracks }) => (
  <li className={styles.row}>
    {tracks === null ? (
      <Tag>not on the SFU</Tag>
    ) : tracks.length === 0 ? (
      <Tag>nothing published</Tag>
    ) : (
      tracks.map((track) => (
        <Tag key={track.source} on={!track.muted}>
          {track.source}
          {track.muted && " muted"}
          {track.speaking && " speaking"}
          {track.encrypted && " e2ee"}
          {track.processor && ` ${track.processor}`}
          {track.resolution &&
            ` ${track.resolution.width}×${track.resolution.height}`}
        </Tag>
      ))
    )}
  </li>
);

function membershipKind(event: MatrixEvent): string {
  return event.getType() === EventType.RTCMembershipStable
    ? "sticky event"
    : "state event";
}

function transportLabel(transport: Record<string, unknown>): string {
  const url = transport.livekit_service_url ?? transport.url;
  return typeof url === "string" ? url : String(transport.type);
}

/** The time, once a second while `ticking`: for countdowns. */
function useNow(ticking: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return (): void => clearInterval(timer);
  }, [ticking]);
  return now;
}
