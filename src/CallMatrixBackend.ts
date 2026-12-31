/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  createSdkMatrixBackend,
  type SdkMatrixBackend,
} from "@element-hq/matrixrtc-sdk";
import { type MatrixClient, type Room } from "matrix-js-sdk";

/** What a call needs of the client beyond the SDK's part. */
type CallClientPart = Pick<
  MatrixClient,
  // To decrypt reactions and raised hands, and to lower a hand
  | "decryptEventIfNeeded"
  | "redactEvent"
  // To show our own display name and avatar
  | "getUser"
  // To change them, where the host lets us (`supportsProfileChanges`)
  | "setDisplayName"
  | "setAvatarUrl"
  | "uploadContent"
  // For the developer settings
  | "doesServerSupportUnstableFeature"
  | "getCrypto"
  // Rageshakes
  | "isKeyBackupKeyStored"
> & { secretStorage: Pick<MatrixClient["secretStorage"], "hasKey"> };

/** What a call needs of the room beyond the SDK's part. */
type CallRoomPart = Pick<
  Room,
  // To show the room in the header and the invite link
  | "name"
  | "getMxcAvatarUrl"
  // Determines whether to offer the invite link
  | "getJoinRule"
  // To find the hands already raised in the room
  | "relations"
  // Determines the encryption system, where no shared key is in use
  | "hasEncryptionStateEvent"
>;

/**
 * STOP GAP: everything a call needs from Matrix on one object. Its
 * `clientEmitter` also carries `MatrixEventEvent.Decrypted` (reactions); its
 * `roomEmitter` every room event.
 */
export interface CallMatrixBackend
  extends SdkMatrixBackend, CallClientPart, CallRoomPart {}

/** A call's backend from a client and a room. */
export function createCallMatrixBackend(
  client: Parameters<typeof createSdkMatrixBackend>[0] & CallClientPart,
  room: Parameters<typeof createSdkMatrixBackend>[1] & CallRoomPart,
): CallMatrixBackend {
  return {
    ...createSdkMatrixBackend(client, room),
    decryptEventIfNeeded: client.decryptEventIfNeeded.bind(client),
    redactEvent: client.redactEvent.bind(client),
    getUser: client.getUser.bind(client),
    setDisplayName: client.setDisplayName.bind(client),
    setAvatarUrl: client.setAvatarUrl.bind(client),
    uploadContent: client.uploadContent.bind(client),
    doesServerSupportUnstableFeature:
      client.doesServerSupportUnstableFeature.bind(client),
    getCrypto: client.getCrypto.bind(client),
    isKeyBackupKeyStored: client.isKeyBackupKeyStored.bind(client),
    secretStorage: {
      hasKey: client.secretStorage.hasKey.bind(client.secretStorage),
    },
    // Read through: the room is renamed while we show it
    get name() {
      return room.name;
    },
    getMxcAvatarUrl: room.getMxcAvatarUrl.bind(room),
    getJoinRule: room.getJoinRule.bind(room),
    get relations() {
      return room.relations;
    },
    hasEncryptionStateEvent: room.hasEncryptionStateEvent.bind(room),
  };
}
