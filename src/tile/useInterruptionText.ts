/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type TFunction } from "i18next";
import { type Transport } from "matrix-js-sdk/lib/matrixrtc";
import { useTranslation } from "react-i18next";

import { developerMode, showConnectionStats, useSetting } from "../settings";
import { type CallReconnectingReason } from "../state/CallViewModel/reconnectingReason";
import { type RemoteMediaInterruption } from "../state/media/RemoteUserMediaViewModel";

/**
 * The tooltip for the spinner on our own tile: which of our connections is
 * down. Undefined while none is.
 */
export function useLocalInterruptionTooltip(
  reason: CallReconnectingReason | null,
  transport: Transport | undefined,
): string | undefined {
  const { t } = useTranslation();
  const technical = useShowTechnicalDetails();

  if (reason === null) return undefined;
  return withTechnicalDetails(
    localSentence(t, reason),
    technical && [reason, transportUrl(transport)],
  );
}

/**
 * The accessible name for the spinner on another user's tile: the state
 * their media is in. Undefined while it flows.
 */
export function useRemoteInterruptionLabel(
  interruption: RemoteMediaInterruption | null,
): string | undefined {
  const { t } = useTranslation();
  switch (interruption?.kind) {
    case undefined:
      return undefined;
    case "not-arrived":
      return t("video_tile.remote_media_connecting_label");
    case "reconnecting":
      return t("common.reconnecting");
    case "failed":
      return t("video_tile.remote_media_failed_label");
  }
}

/**
 * The tooltip for the spinner on another user's tile: why their media is not
 * flowing. Undefined while it is.
 */
export function useRemoteInterruptionTooltip(
  interruption: RemoteMediaInterruption | null,
  {
    displayName,
    rtcBackendIdentity,
    transport,
  }: {
    displayName: string;
    rtcBackendIdentity: string;
    transport: Transport | undefined;
  },
): string | undefined {
  const { t } = useTranslation();
  const technical = useShowTechnicalDetails();

  if (interruption === null) return undefined;
  return withTechnicalDetails(
    remoteSentence(t, interruption, displayName),
    technical && [
      interruption.kind === "failed" ? interruption.error.message : undefined,
      rtcBackendIdentity,
      transportUrl(transport),
    ],
  );
}

function useShowTechnicalDetails(): boolean {
  const [developer] = useSetting(developerMode);
  const [connectionStats] = useSetting(showConnectionStats);
  return developer || connectionStats;
}

function localSentence(t: TFunction, reason: CallReconnectingReason): string {
  switch (reason) {
    case "sync":
    case "membership":
    case "probablyLeft":
      return t("video_tile.reconnecting_homeserver");
    case "livekit":
      return t("video_tile.reconnecting_media_server");
  }
}

function remoteSentence(
  t: TFunction,
  interruption: RemoteMediaInterruption,
  name: string,
): string {
  switch (interruption.kind) {
    case "not-arrived":
      return t("video_tile.remote_media_not_arrived", { name });
    case "reconnecting":
      return t("video_tile.remote_media_reconnecting", { name });
    case "failed":
      return t("video_tile.remote_media_failed", { name });
  }
}

function transportUrl(transport: Transport | undefined): string | undefined {
  if (transport === undefined) return undefined;
  const url: unknown = transport.livekit_service_url ?? transport.url;
  return typeof url === "string" ? url : undefined;
}

function withTechnicalDetails(
  sentence: string,
  details: false | (string | undefined)[],
): string {
  const shown = details === false ? [] : details.filter((d) => d !== undefined);
  return shown.length === 0 ? sentence : `${sentence} (${shown.join(", ")})`;
}
