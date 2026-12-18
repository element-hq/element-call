/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type BackendConnection,
  type ConnectionQuality,
  type CombinedConnectionQuality,
} from "./api";
import { MediaConnectionState } from "./media-backend/api";

/**
 * Our connection as the SFUs rate it: the worst rating over every connection,
 * the ones we only receive on included. No rating counts while any connection
 * is down, and a connection that has not rated us yet hides nothing.
 */
export function combinedConnectionQuality(
  connections: BackendConnection[],
): CombinedConnectionQuality {
  if (connections.some(isDown)) return "pending";
  const ratings = connections
    .map(({ quality }) => quality)
    .filter((quality) => quality !== null);
  if (ratings.length === 0) return "pending";
  return ratings.reduce((worst, quality) =>
    severity[quality] > severity[worst] ? quality : worst,
  );
}

/**
 * One log line for a change of `combinedConnectionQuality`, naming each SFU's part
 * in it, so that a bug report alone says which SFU rated us down.
 */
export function describeCombinedConnectionQuality(
  quality: CombinedConnectionQuality,
  connections: BackendConnection[],
  isOwn: (connection: BackendConnection) => boolean,
): string {
  const name = (connection: BackendConnection): string =>
    `${isOwn(connection) ? "own " : ""}${sfuName(connection)}`;
  const down = connections.filter(isDown);
  const detail =
    down.length > 0
      ? down.map((c) => `${name(c)} ${stateName(c.state)}`)
      : connections.map((c) => `${name(c)}: ${c.quality ?? "unrated"}`);
  return `own connection quality ${quality} (${detail.join("; ") || "no connection"})`;
}

const severity: Record<ConnectionQuality, number> = {
  excellent: 0,
  good: 1,
  poor: 2,
  lost: 3,
};

function isDown({ state }: BackendConnection): boolean {
  return (
    state instanceof Error ||
    state === MediaConnectionState.Reconnecting ||
    state === MediaConnectionState.Disconnected
  );
}

function stateName(state: BackendConnection["state"]): string {
  return state instanceof Error ? `failed: ${state.message}` : state;
}

function sfuName({ transport, resolved }: BackendConnection): string {
  const url = [
    resolved?.url,
    transport.livekit_service_url,
    transport.url,
  ].find((candidate) => typeof candidate === "string");
  if (url === undefined) return transport.type;
  // Not URL.parse: Safari has it only from 18
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}
