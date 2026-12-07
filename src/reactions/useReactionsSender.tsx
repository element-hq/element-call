/*
Copyright 2024 Milton Moura <miltonmoura@gmail.com>

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  EventStatus,
  EventType,
  HTTPError,
  type ISendEventResponse,
  type MatrixClient,
  RelationType,
  type Room,
  safeGetRetryAfterMs,
} from "matrix-js-sdk";
import {
  createContext,
  type RefObject,
  use,
  type ReactNode,
  useCallback,
  useMemo,
  useRef,
  type JSX,
} from "react";
import { logger } from "matrix-js-sdk/lib/logger";
import { secureRandomString } from "matrix-js-sdk/lib/randomstring";

import { useClientState } from "../ClientContext";
import { ElementCallReactionEventType, type ReactionOption } from ".";
import { type CallViewModel } from "../state/CallViewModel/CallViewModel";
import { useBehavior } from "../useBehavior";
import { constant } from "../state/Behavior";

const noMembershipEvent$ = constant(undefined);

/** How long to hold back when the homeserver rate limits us without saying. */
const DEFAULT_RATE_LIMIT_MS = 5000;

/**
 * A reaction or raised hand that was not sent because the homeserver is rate
 * limiting us.
 */
export class ReactionRateLimitedError extends Error {
  public constructor(public readonly retryAfterMs: number) {
    super(`Rate limited, retry after ${retryAfterMs}ms`);
    this.name = "ReactionRateLimitedError";
  }
}

interface ReactionsSenderContextType {
  supportsReactions: boolean;
  toggleRaisedHand: () => Promise<void>;
  sendReaction: (reaction: ReactionOption) => Promise<void>;
}

export const ReactionsSenderContext = createContext<
  ReactionsSenderContextType | undefined
>(undefined);

export const useReactionsSender = (): ReactionsSenderContextType => {
  const context = use(ReactionsSenderContext);
  if (!context) {
    throw new Error("useReactions must be used within a ReactionsProvider");
  }
  return context;
};

/**
 * Provider that handles sending a reaction or hand raised event to a call.
 */
export const ReactionsSenderProvider = ({
  children,
  room,
  client,
  vm,
}: {
  children: ReactNode;
  /** The room the reactions are sent in, and its local echo of each. */
  room: Pick<Room, "roomId" | "getEventForTxnId">;
  client: Pick<
    MatrixClient,
    // Our own identity, which reactions and raised hands are keyed by
    | "getUserId"
    | "getDeviceId"
    // Sending reactions and raising a hand
    | "sendEvent"
    // Lowering a hand
    | "redactEvent"
    // Dropping the local echo of one that failed
    | "cancelPendingEvent"
  >;
  /** Our own membership, which the reactions relate to, and the current reactions. */
  vm: CallViewModel;
}): JSX.Element => {
  const clientState = useClientState();
  const supportsReactions =
    clientState?.state === "valid" && clientState.supportedFeatures.reactions;
  const myMembershipIdentifier = `${client.getUserId()}:${client.getDeviceId()}`;

  const localMember = useBehavior(vm.localMember$);
  const myMembershipEvent = useBehavior(
    localMember?.matrixEventId$ ?? noMembershipEvent$,
  );

  const reactions = useBehavior(vm.reactions$);
  const myReaction = useMemo(
    () =>
      myMembershipIdentifier !== undefined
        ? reactions[myMembershipIdentifier]
        : undefined,
    [myMembershipIdentifier, reactions],
  );

  const handsRaised = useBehavior(vm.handsRaised$);
  const myRaisedHand = useMemo(
    () =>
      myMembershipIdentifier !== undefined
        ? handsRaised[myMembershipIdentifier]
        : undefined,
    [myMembershipIdentifier, handsRaised],
  );

  const rateLimitedUntil = useRef(0);
  const send = useCallback(
    async (
      sendWithTxnId: (txnId: string) => Promise<ISendEventResponse>,
    ): Promise<ISendEventResponse> =>
      sendWithoutBlockingRoom(client, room, rateLimitedUntil, sendWithTxnId),
    [client, room],
  );

  const toggleRaisedHand = useCallback(async () => {
    if (!myMembershipIdentifier) {
      return;
    }
    const myReactionId = myRaisedHand?.reactionEventId;

    if (!myReactionId) {
      try {
        if (!myMembershipEvent) {
          throw new Error("Cannot find own membership event");
        }
        const reaction = await send(async (txnId) =>
          client.sendEvent(
            room.roomId,
            EventType.Reaction,
            {
              "m.relates_to": {
                rel_type: RelationType.Annotation,
                event_id: myMembershipEvent,
                key: "🖐️",
              },
            },
            txnId,
          ),
        );
        logger.debug("Sent raise hand event", reaction.event_id);
      } catch (ex) {
        logger.error("Failed to send raised hand", ex);
        if (ex instanceof ReactionRateLimitedError) throw ex;
      }
    } else {
      try {
        await send(async (txnId) =>
          client.redactEvent(room.roomId, myReactionId, txnId),
        );
        logger.debug("Redacted raise hand event");
      } catch (ex) {
        logger.error("Failed to redact reaction event", myReactionId, ex);
        throw ex;
      }
    }
  }, [
    myMembershipEvent,
    myMembershipIdentifier,
    myRaisedHand,
    client,
    room,
    send,
  ]);

  const sendReaction = useCallback(
    async (reaction: ReactionOption) => {
      if (!myMembershipIdentifier || myReaction) {
        // We're still reacting
        return;
      }
      if (!myMembershipEvent) {
        throw new Error("Cannot find own membership event");
      }
      await send(async (txnId) =>
        client.sendEvent(
          room.roomId,
          ElementCallReactionEventType,
          {
            "m.relates_to": {
              rel_type: RelationType.Reference,
              event_id: myMembershipEvent,
            },
            emoji: reaction.emoji,
            name: reaction.name,
          },
          txnId,
        ),
      );
    },
    [myMembershipEvent, myReaction, client, room, myMembershipIdentifier, send],
  );

  return (
    <ReactionsSenderContext
      value={{
        supportsReactions,
        toggleRaisedHand,
        sendReaction,
      }}
    >
      {children}
    </ReactionsSenderContext>
  );
};

/**
 * Sends one of our events so that a failure stays ours. The client keeps the
 * local echo of an event it could not send, and refuses every later event in
 * the room until the user retries or deletes it — the host's own messages
 * included.
 */
async function sendWithoutBlockingRoom(
  client: Pick<MatrixClient, "cancelPendingEvent">,
  room: Pick<Room, "getEventForTxnId">,
  rateLimitedUntil: RefObject<number>,
  send: (txnId: string) => Promise<ISendEventResponse>,
): Promise<ISendEventResponse> {
  const waitMs = rateLimitedUntil.current - Date.now();
  if (waitMs > 0) throw new ReactionRateLimitedError(waitMs);

  const txnId = secureRandomString(16);
  try {
    return await send(txnId);
  } catch (e) {
    const echo = room.getEventForTxnId(txnId);
    if (echo?.status === EventStatus.NOT_SENT) client.cancelPendingEvent(echo);

    if (e instanceof HTTPError && e.isRateLimitError()) {
      const retryAfterMs = safeGetRetryAfterMs(e, DEFAULT_RATE_LIMIT_MS);
      rateLimitedUntil.current = Date.now() + retryAfterMs;
      throw new ReactionRateLimitedError(retryAfterMs);
    }
    throw e;
  }
}
