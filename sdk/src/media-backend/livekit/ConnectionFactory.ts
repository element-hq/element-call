/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type BaseKeyProvider,
  Room as LivekitRoom,
  type RoomOptions,
} from "livekit-client";
// Inline so that the worker also loads when the SDK is served from another
// origin than the page
import E2EEWorker from "livekit-client/e2ee-worker?worker&inline";
import { type Logger } from "matrix-js-sdk/lib/logger";

import { type MediaQuality } from "../../config";
import { type PublishRequest } from "../../media-api";
import { type Behavior } from "../../reactive/Behavior";
import { type ObservableScope } from "../../reactive/ObservableScope";
import { type ConnectionRole, type SFUConfig } from "./auth";
import { Connection } from "./Connection";
import { type ConnectionSlots } from "./ConnectionSlots";
import { buildLiveKitOptions } from "./livekitOptions";
import {
  audioCaptureOptions,
  type PublishRequestFor,
  videoCaptureOptions,
  videoPublishOptions,
} from "./publishOptions";

export interface ConnectionFactory {
  /** Creates the connection a fetched token leads to; the caller starts it. */
  createConnection(
    scope: ObservableScope,
    role: ConnectionRole,
    config: SFUConfig,
    slots: ConnectionSlots,
    logger: Logger,
  ): Connection;
}

/**
 * Creates a connection per SFU room and identity the tokens lead to, each
 * with a LiveKit room of its own that captures from the devices the host
 * selected.
 */
export class LivekitConnectionFactory implements ConnectionFactory {
  public constructor(
    private readonly publish: PublishRequest[],
    private readonly audioOutputDeviceId$: Behavior<string | undefined>,
    private readonly keyProvider: BaseKeyProvider | undefined,
    private readonly mediaQuality: MediaQuality | undefined,
  ) {}

  public createConnection(
    scope: ObservableScope,
    role: ConnectionRole,
    config: SFUConfig,
    slots: ConnectionSlots,
    logger: Logger,
  ): Connection {
    return new Connection(
      {
        role,
        config,
        slots,
        scope,
        livekitRoomFactory: () =>
          new LivekitRoom(
            roomOptions(
              this.publish,
              this.audioOutputDeviceId$.value,
              this.keyProvider,
              this.mediaQuality,
            ),
          ),
      },
      logger,
    );
  }
}

/** The initial requests become the room's defaults, so that one permission prompt covers both. */
function roomOptions(
  publish: PublishRequest[],
  audioOutputDeviceId: string | undefined,
  keyProvider: BaseKeyProvider | undefined,
  mediaQuality: MediaQuality | undefined,
): RoomOptions {
  const base = buildLiveKitOptions(mediaQuality);
  const microphone = initialRequest(publish, "microphone");
  const camera = initialRequest(publish, "camera");
  return {
    ...base,
    videoCaptureDefaults: {
      ...base.videoCaptureDefaults,
      ...(camera && videoCaptureOptions(camera)),
    },
    publishDefaults: {
      ...base.publishDefaults,
      ...(camera && videoPublishOptions(camera.capture)),
    },
    audioCaptureDefaults: {
      ...base.audioCaptureDefaults,
      ...(microphone && audioCaptureOptions(microphone)),
    },
    audioOutput: { deviceId: audioOutputDeviceId },
    // Every room needs a worker of its own: one gets confused by streams from
    // several rooms
    e2ee: keyProvider && { keyProvider, worker: new E2EEWorker() },
  };
}

function initialRequest<S extends "microphone" | "camera">(
  publish: PublishRequest[],
  source: S,
): PublishRequestFor<S> | undefined {
  return publish.find(
    (request): request is PublishRequestFor<S> => request.source === source,
  );
}
