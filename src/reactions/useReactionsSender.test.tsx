/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import {
  EventStatus,
  type MatrixClient,
  MatrixError,
  type MatrixEvent,
  type Room,
} from "matrix-js-sdk";
import { type ReactNode } from "react";

import {
  ReactionRateLimitedError,
  ReactionsSenderProvider,
  useReactionsSender,
} from "./useReactionsSender";
import { ReactionSet } from ".";
import { getBasicCallViewModelEnvironment } from "../utils/test-viewmodel";
import { alice, local } from "../utils/test-fixtures";

afterEach(() => {
  vi.useRealTimers();
});

test("drops the local echo of a reaction that could not be sent", async () => {
  const { sender, client, matrixRoom } = setup();
  const echo = echoWithStatus(EventStatus.NOT_SENT);
  vi.mocked(client.sendEvent).mockRejectedValue(new Error("offline"));
  vi.mocked(matrixRoom.getEventForTxnId).mockReturnValue(echo);

  await expect(sender.sendReaction(ReactionSet[0])).rejects.toThrow("offline");

  expect(matrixRoom.getEventForTxnId).toHaveBeenCalledWith(
    vi.mocked(client.sendEvent).mock.calls[0][3],
  );
  expect(client.cancelPendingEvent).toHaveBeenCalledWith(echo);
});

test("leaves alone a local echo that is not marked unsent", async () => {
  const { sender, client, matrixRoom } = setup();
  vi.mocked(client.sendEvent).mockRejectedValue(new Error("offline"));
  vi.mocked(matrixRoom.getEventForTxnId).mockReturnValue(
    echoWithStatus(EventStatus.SENDING),
  );

  await expect(sender.sendReaction(ReactionSet[0])).rejects.toThrow("offline");

  expect(client.cancelPendingEvent).not.toHaveBeenCalled();
});

test("holds reactions back for as long as the homeserver asks", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { sender, client } = setup();
  vi.mocked(client.sendEvent).mockRejectedValueOnce(rateLimited(2000));

  await expect(sender.sendReaction(ReactionSet[0])).rejects.toEqual(
    new ReactionRateLimitedError(2000),
  );
  vi.advanceTimersByTime(1000);
  await expect(sender.sendReaction(ReactionSet[0])).rejects.toBeInstanceOf(
    ReactionRateLimitedError,
  );
  expect(client.sendEvent).toHaveBeenCalledOnce();

  vi.advanceTimersByTime(1001);
  await sender.sendReaction(ReactionSet[0]);
  expect(client.sendEvent).toHaveBeenCalledTimes(2);
});

test("holds back for a while when the homeserver does not say how long", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { sender, client } = setup();
  vi.mocked(client.sendEvent).mockRejectedValueOnce(
    new MatrixError({ errcode: "M_LIMIT_EXCEEDED" }, 429),
  );

  await expect(sender.sendReaction(ReactionSet[0])).rejects.toEqual(
    new ReactionRateLimitedError(5000),
  );
});

test("reports a rate limited raised hand, and drops its local echo", async () => {
  const { sender, client, matrixRoom } = setup();
  const echo = echoWithStatus(EventStatus.NOT_SENT);
  vi.mocked(client.sendEvent).mockRejectedValue(rateLimited(2000));
  vi.mocked(matrixRoom.getEventForTxnId).mockReturnValue(echo);

  await expect(sender.toggleRaisedHand()).rejects.toBeInstanceOf(
    ReactionRateLimitedError,
  );
  expect(client.cancelPendingEvent).toHaveBeenCalledWith(echo);
});

test("holds a raised hand back while rate limited", async () => {
  const { sender, client } = setup();
  vi.mocked(client.sendEvent).mockRejectedValueOnce(rateLimited(2000));

  await expect(sender.sendReaction(ReactionSet[0])).rejects.toBeInstanceOf(
    ReactionRateLimitedError,
  );
  await expect(sender.toggleRaisedHand()).rejects.toBeInstanceOf(
    ReactionRateLimitedError,
  );
  expect(client.sendEvent).toHaveBeenCalledOnce();
});

function setup(): {
  sender: ReturnType<typeof useReactionsSender>;
  client: MatrixClient;
  matrixRoom: Room;
} {
  const { vm, client, matrixRoom } = getBasicCallViewModelEnvironment([
    local,
    alice,
  ]);
  const { result } = renderHook(useReactionsSender, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <ReactionsSenderProvider vm={vm} room={matrixRoom} client={client}>
        {children}
      </ReactionsSenderProvider>
    ),
  });
  return { sender: result.current, client, matrixRoom };
}

function echoWithStatus(status: EventStatus): MatrixEvent {
  return { status } as Partial<MatrixEvent> as MatrixEvent;
}

function rateLimited(retryAfterMs: number): MatrixError {
  return new MatrixError(
    { errcode: "M_LIMIT_EXCEEDED", retry_after_ms: retryAfterMs },
    429,
  );
}
