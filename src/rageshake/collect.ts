/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk";
import { type CryptoApi } from "matrix-js-sdk/lib/crypto-api";
import { logger } from "matrix-js-sdk/lib/logger";
import { deepCompare } from "matrix-js-sdk/lib/utils";

import { Config } from "../config/Config";
import { DEFAULT_CONFIG } from "../config/ConfigOptions";
import {
  advancedCamera as advancedCameraSetting,
  advancedScreenShare as advancedScreenShareSetting,
} from "../settings";
import { getLogsForReport, type LogEntry } from "./store";

export interface Rageshake {
  metadata: RageshakeMetadata;
  logs: LogEntry[];
}

export interface RageshakeMetadata {
  [key: string]: string;
}

export type ClientRageshakeParts = Pick<
  MatrixClient,
  "getUserId" | "getDeviceId" | "getUser" | "getCrypto" | "isKeyBackupKeyStored"
> & { secretStorage: Pick<MatrixClient["secretStorage"], "hasKey"> };

export interface CollectRageshakeOptions {
  sendLogs: boolean;
  rageshakeRequestId?: string;
  description?: string;
  roomId?: string;
  label?: string;
}

/**
 * Generate a {@link Rageshake} suitable for submitting or downloading.
 */
export async function collectRageshake(
  client: ClientRageshakeParts | undefined,
  opts: CollectRageshakeOptions,
): Promise<Rageshake> {
  let userAgent = "UNKNOWN";
  if (window.navigator && window.navigator.userAgent) {
    userAgent = window.navigator.userAgent;
  }

  let touchInput = "UNKNOWN";
  try {
    // MDN claims broad support across browsers
    touchInput = String(window.matchMedia("(pointer: coarse)").matches);
  } catch (e) {
    logger.warn("Could not get coarse pointer for rageshake collection.", e);
  }

  let description = opts.rageshakeRequestId
    ? `Rageshake ${opts.rageshakeRequestId}`
    : "";
  if (opts.description) description += `: ${opts.description}`;

  const metadata: RageshakeMetadata = {
    text: description ?? "User did not supply any additional text.",
    app: "matrix-video-chat",
    version: (import.meta.env.VITE_APP_VERSION as string) || "dev",
    user_agent: userAgent,
    installed_pwa: "false",
    touch_input: touchInput,
    call_backend: "livekit",
    hostname: window.location.hostname,
  };

  if (client) {
    const userId = client.getUserId()!;
    const user = client.getUser(userId);
    metadata["display_name"] = user?.displayName ?? "";
    metadata["user_id"] = userId;
    metadata["device_id"] = client.getDeviceId() ?? "";

    if (opts.roomId) {
      metadata.room_id = opts.roomId;
    }

    const crypto = client.getCrypto();
    if (crypto) {
      Object.assign(metadata, await collectCryptoInfo(crypto));
      Object.assign(metadata, await collectRecoveryInfo(client, crypto));
    }
  }

  if (opts.label) {
    metadata.label = opts.label;
  }

  // add storage persistence/quota information
  if (navigator.storage && navigator.storage.persisted) {
    try {
      metadata.storageManager_persisted = String(
        await navigator.storage.persisted(),
      );
    } catch (e) {
      logger.warn("could not get navigator peristed storage", e);
    }
  } else if (document.hasStorageAccess) {
    // Safari
    try {
      metadata.storageManager_persisted = String(
        await document.hasStorageAccess(),
      );
    } catch (e) {
      logger.warn("could not get storage access", e);
    }
  }

  // Add custom media related information to the rageshake issue description.
  // Used to quickly identify issues due to untested configurations.
  if (!deepCompare(Config.get().media_quality, DEFAULT_CONFIG.media_quality)) {
    metadata.custom_media_quality_in_config = "true";
  }
  if (advancedCameraSetting.getValue()) {
    metadata.devTools_advancedCameraSettings = "true";
  }
  if (advancedScreenShareSetting.getValue()) {
    metadata.devTools_advancedScreenShareSetting = "true";
  }

  if (navigator.storage && navigator.storage.estimate) {
    try {
      const estimate: {
        quota?: number;
        usage?: number;
        usageDetails?: { [x: string]: unknown };
      } = await navigator.storage.estimate();
      metadata.storageManager_quota = String(estimate.quota);
      metadata.storageManager_usage = String(estimate.usage);
      if (estimate.usageDetails) {
        Object.keys(estimate.usageDetails).forEach((k) => {
          metadata[`storageManager_usage_${k}`] = String(
            estimate.usageDetails![k],
          );
        });
      }
    } catch (e) {
      logger.warn("could not obatain storage estimate", e);
    }
  }

  if (opts.rageshakeRequestId) {
    metadata.group_call_rageshake_request_id = opts.rageshakeRequestId;
  }

  return { metadata, logs: opts.sendLogs ? await getLogsForReport() : [] };
}

/**
 * Collects crypto related information.
 */
async function collectCryptoInfo(
  cryptoApi: CryptoApi,
): Promise<RageshakeMetadata> {
  const ownDeviceKeys = await cryptoApi.getOwnDeviceKeys();
  const crossSigningStatus = await cryptoApi.getCrossSigningStatus();
  return {
    crypto_version: cryptoApi.getVersion(),
    device_keys: `curve25519:${ownDeviceKeys.curve25519}, ed25519:${ownDeviceKeys.ed25519}`,
    cross_signing_ready: String(await cryptoApi.isCrossSigningReady()),
    cross_signing_key: (await cryptoApi.getCrossSigningKeyId()) ?? "n/a",
    cross_signing_privkey_in_secret_storage: String(
      crossSigningStatus.privateKeysInSecretStorage,
    ),
    cross_signing_master_privkey_cached: String(
      crossSigningStatus.privateKeysCachedLocally.masterKey,
    ),
    cross_signing_self_signing_privkey_cached: String(
      crossSigningStatus.privateKeysCachedLocally.selfSigningKey,
    ),
    cross_signing_user_signing_privkey_cached: String(
      crossSigningStatus.privateKeysCachedLocally.userSigningKey,
    ),
  };
}

/**
 * Collects information about secret storage and backup.
 */
async function collectRecoveryInfo(
  client: ClientRageshakeParts,
  cryptoApi: CryptoApi,
): Promise<RageshakeMetadata> {
  const sessionBackupKeyFromCache =
    await cryptoApi.getSessionBackupPrivateKey();
  return {
    secret_storage_ready: String(await cryptoApi.isSecretStorageReady()),
    secret_storage_key_in_account: String(await client.secretStorage.hasKey()),
    session_backup_key_in_secret_storage: String(
      !!(await client.isKeyBackupKeyStored()),
    ),
    session_backup_key_cached: String(!!sessionBackupKeyFromCache),
    session_backup_key_well_formed: String(
      sessionBackupKeyFromCache instanceof Uint8Array,
    ),
  };
}
