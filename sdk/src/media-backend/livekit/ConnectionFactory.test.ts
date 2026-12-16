/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type RemoteParticipant,
  type RemoteTrackPublication,
  type RoomOptions,
  Track,
} from "livekit-client";
import { logger } from "matrix-js-sdk/lib/logger";
import { BehaviorSubject } from "rxjs";
import { describe, expect, it, vi } from "vitest";

import { type MediaQuality } from "../../config";
import { type PublishRequest } from "../../media-api";
import { type Behavior, constant } from "../../reactive/Behavior";
import { testScope } from "../../utils/test";
import { type Connection } from "./Connection";
import { LivekitConnectionFactory } from "./ConnectionFactory";
import { exampleSfuConfig } from "./test";

/**
 * Builds a connection and hands back the options its LiveKit room was built
 * with. The room is a real one: it never connects, and its options are what
 * the factory gave it, filled in with LiveKit's defaults.
 */
function create(
  publish: PublishRequest[],
  mediaQuality?: MediaQuality,
  audioOutputDeviceId?: string,
  receiveVideo$: Behavior<boolean> = constant(true),
): { connection: Connection; options: RoomOptions } {
  const factory = new LivekitConnectionFactory(
    publish,
    constant(audioOutputDeviceId),
    receiveVideo$,
    undefined,
    mediaQuality,
  );
  const connection = factory.createConnection(
    testScope(),
    exampleSfuConfig(),
    logger,
  );
  return { connection, options: connection.livekitRoom.options };
}

describe("LivekitConnectionFactory", () => {
  it("gives each connection the receive video choice to follow", () => {
    const receiveVideo$ = new BehaviorSubject(true);
    const { connection } = create([], undefined, undefined, receiveVideo$);
    const camera = {
      kind: Track.Kind.Video,
      isDesired: true,
      setSubscribed: vi.fn(),
    } as unknown as RemoteTrackPublication;
    connection.livekitRoom.remoteParticipants.set("@bob:example.org:DEV", {
      trackPublications: new Map([["camera", camera]]),
    } as unknown as RemoteParticipant);

    receiveVideo$.next(false);

    expect(camera.setSubscribed).toHaveBeenCalledWith(false);
  });

  it("builds the room on the defaults where nothing is requested", () => {
    const { options } = create([]);

    expect(options.publishDefaults).toMatchObject({ videoCodec: "vp8" });
    expect(options.videoCaptureDefaults).toMatchObject({
      resolution: expect.objectContaining({ height: 720 }),
    });
    expect(options.audioOutput).toEqual({ deviceId: undefined });
    expect(options.e2ee).toBeUndefined();
  });

  it("makes the initial microphone request the room's audio defaults", () => {
    const { options } = create([
      {
        source: "microphone",
        deviceId: "mic-1",
        capture: {
          echoCancellation: false,
          noiseSuppression: true,
          autoGainControl: false,
        },
      },
    ]);

    expect(options.audioCaptureDefaults).toMatchObject({
      deviceId: "mic-1",
      echoCancellation: false,
      noiseSuppression: true,
      autoGainControl: false,
    });
  });

  it("makes the initial camera request the room's video and publish defaults", () => {
    const { options } = create(
      [
        {
          source: "camera",
          deviceId: "cam-1",
          capture: {
            resolution: { width: 1920, height: 1080, frameRate: 60 },
            maxBitrate: 4_000_000,
            maxFramerate: 60,
            codec: "vp9",
          },
        },
      ],
      { video_codec: "h264" },
    );

    expect(options.videoCaptureDefaults).toMatchObject({
      deviceId: "cam-1",
      resolution: { width: 1920, height: 1080, frameRate: 60 },
    });
    // The request wins over the media quality settings
    expect(options.publishDefaults).toMatchObject({
      videoEncoding: { maxBitrate: 4_000_000, maxFramerate: 60 },
      videoCodec: "vp9",
    });
  });

  it("applies the media quality settings where the requests leave the defaults", () => {
    const { options } = create([{ source: "camera" }], {
      video_codec: "av1",
      video: { max_bitrate: 900_000, max_framerate: 24 },
    });

    expect(options.publishDefaults).toMatchObject({
      videoEncoding: { maxBitrate: 900_000, maxFramerate: 24 },
      videoCodec: "av1",
    });
  });

  it("plays on the output device selected when the room is built", () => {
    const { options } = create([], undefined, "speaker");
    expect(options.audioOutput).toEqual({ deviceId: "speaker" });
  });

  it("hands the connection the token to connect with", () => {
    const { connection } = create([]);
    expect(connection.config).toEqual(exampleSfuConfig());
  });
});
