/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { EventStatus, type MatrixClient, type Room } from "matrix-js-sdk";
import { secureRandomString } from "matrix-js-sdk/lib/randomstring";

/**
 * Sends a room event so that a failure to send it stays ours. A client that
 * keeps its unsent events apart from the timeline, as Element Web's does, holds
 * on to the local echo of one it could not send, and then refuses every later
 * event in the room — the host's own messages included — until the user
 * retries or deletes it.
 *
 * @param send - Sends the event as the transaction it is given.
 */
export async function sendWithoutBlockingRoom<T>(
  client: Pick<MatrixClient, "cancelPendingEvent">,
  room: Pick<Room, "getEventForTxnId">,
  send: (txnId: string) => Promise<T>,
): Promise<T> {
  const txnId = secureRandomString(16);
  try {
    return await send(txnId);
  } catch (e) {
    const echo = room.getEventForTxnId(txnId);
    if (echo?.status === EventStatus.NOT_SENT) client.cancelPendingEvent(echo);
    throw e;
  }
}
