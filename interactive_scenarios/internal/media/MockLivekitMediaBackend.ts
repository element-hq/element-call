/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type BackendConnection,
  type Behavior,
  type DataPacket,
  E2eeType,
  type EncryptionError,
  type HandedOverTrack,
  type MediaBackend,
  type MediaBackendContext,
  type MediaBackendFactory,
  MediaConnectionState,
  type MediaSource,
  type ObservableScope,
  type PublishRequest,
  type RTCMember,
} from "@element-hq/matrixrtc-sdk";
import { type Transport } from "matrix-js-sdk/lib/matrixrtc";
import { BehaviorSubject, filter, firstValueFrom, Subject } from "rxjs";

import { type ScenarioLog } from "../log";
import {
  createMockTrack,
  type MockTrack,
  type Resolution,
  RESOLUTIONS,
  type SdkTrack,
} from "./mockTracks";

export interface RemotePublishOptions {
  muted?: boolean;
  /** Defaults to whether the call is encrypted. */
  encrypted?: boolean;
  /** Of a camera or a screen. A camera takes the next of the backend's where left out. */
  resolution?: Resolution;
}

/** One remote participant on the SFU, by the identity `${userId}:${deviceId}`. */
export interface RemoteParticipantControl {
  /** Shows up on the SFU with nothing published: the member stops "waiting for media". */
  connect(): void;
  /** Leaves the SFU; the member is back to "waiting for media". */
  disconnect(): void;
  /** Publishes a source, connecting first where needed. */
  publish(source: MediaSource, options?: RemotePublishOptions): void;
  unpublish(source: MediaSource): void;
  /** Unmuting a source a connected participant never published publishes it. */
  setMuted(source: MediaSource, muted: boolean): void;
  /** Drives the microphone's `isActive$` and `audioLevel$`. */
  setSpeaking(speaking: boolean, level?: number): void;
  /** The size the camera, or another video source, arrives in from now on. */
  setResolution(resolution: Resolution, source?: MediaSource): void;
  failEncryption(error: EncryptionError): void;
  /** Arrives on the call's `data$`, once the participant is a member. */
  sendData(topic: string, text: string): void;
}

/** The connection the local member publishes on. */
export interface LocalConnectionControl {
  setConnectionState(state: MediaConnectionState | Error): void;
  /** Loses the connection and gets it back after `ms`. */
  dropAndReconnect(ms: number): void;
  /** The next `prepareLocalTransport` is refused with `error`: the join fails. */
  failNextTransport(error: Error): void;
  /** The next publication is refused with `error`. */
  failNextPublish(error: Error): void;
  /** Whether the SFU restarts the delayed leave on the client's behalf. */
  setCanDelegateDelayedLeave(can: boolean): void;
  setSpeaking(speaking: boolean, level?: number): void;
  /**
   * Makes the local camera a real one, now and for every camera published
   * later: it opens the device the call picks, follows the call's device
   * switcher and closes while the call has the camera off. Off, the camera is
   * drawn. Resolves to false when it is off or the device could not be opened.
   */
  setRealCamera(on: boolean): Promise<boolean>;
}

export interface TrackInfo {
  source: MediaSource;
  muted: boolean;
  speaking: boolean;
  encrypted: boolean;
  /** Of a fake picture; null for audio and for a device's own track. */
  resolution: Resolution | null;
  /** The name of the processor the call runs on the local camera. */
  processor: string | null;
}

/** The SFU's side of the call as the devtools show it. */
export interface MediaSnapshot {
  local: {
    connectionState: string;
    publishing: boolean;
    tracks: TrackInfo[] | null;
    /** Whether the device's own camera stands in for the drawing. */
    realCamera: boolean;
  };
  remotes: { identity: string; label: string; tracks: TrackInfo[] | null }[];
  /** What cameras are published in, in turn. */
  resolutions: Resolution[];
  connections: { transport: Transport; state: string }[];
}

/**
 * LiveKit, in memory: the media half of a scenario's backend. `factory` goes
 * to the call under test, as the `mediaBackend` of its `CallView`. The rest
 * is the SFU and the other participants, driven by the scenario.
 */
export interface MockLivekitMediaBackend {
  factory: MediaBackendFactory;
  local: LocalConnectionControl;
  /** `label` is drawn on the participant's fake camera; the identity where left out. */
  remote(identity: string, label?: string): RemoteParticipantControl;
  /** Changes with every mutation; read `snapshot()` when it does. */
  /**
   * The sizes cameras arrive in: each camera takes the next one in turn, those
   * already published included. One size makes every camera alike; several
   * make a call of mixed devices.
   */
  setResolutions(resolutions: Resolution[]): void;
  revision$: Behavior<number>;
  snapshot(): MediaSnapshot;
}

export interface MockLivekitOptions {
  log: ScenarioLog;
  /** Drawn on the local member's fake camera. */
  localLabel: string;
  /** How long each step of connecting takes. */
  connectStepMs?: number;
  /** What cameras are published in, in turn. 720p where left out. */
  resolutions?: Resolution[];
}

interface Participant {
  identity: string;
  label: string;
  /** What the SFU knows the participant by; the sender of its data packets. */
  backendIdentity: string;
  tracks$: BehaviorSubject<MockTrack[] | null>;
  encryptionError$: Subject<EncryptionError>;
}

interface Session {
  connectionState$: BehaviorSubject<MediaConnectionState | Error>;
  tracks$: BehaviorSubject<MockTrack[] | null>;
  publishing: boolean;
  transports: Map<string, Transport>;
  localTransport: Transport | null;
  data$: Subject<DataPacket>;
  encrypted: boolean;
}

export function createMockLivekitMediaBackend({
  log,
  localLabel,
  connectStepMs = 300,
  resolutions: initialResolutions = [RESOLUTIONS["720p"]],
}: MockLivekitOptions): MockLivekitMediaBackend {
  const revision$ = new BehaviorSubject(0);
  const changed = (): void => revision$.next(revision$.value + 1);
  const participants = new Map<string, Participant>();
  // The session of the participation the call is in, if any
  let session: Session | null = null;
  let nextTransportError: Error | null = null;
  let nextPublishError: Error | null = null;
  let canDelegateDelayedLeave = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let resolutions = initialResolutions;
  let camerasPublished = 0;
  let realCamera = false;
  const nextCameraResolution = (): Resolution =>
    resolutions[camerasPublished++ % resolutions.length];

  return {
    factory: createSession,
    revision$,
    setResolutions(next): void {
      if (next.length === 0) return;
      resolutions = next;
      camerasPublished = 0;
      log.add("remote", "media", "Cameras changed resolution", next);
      const published = [
        ...(session?.tracks$.value ?? []),
        ...[...participants.values()].flatMap(
          ({ tracks$ }) => tracks$.value ?? [],
        ),
      ];
      for (const track of published)
        if (track.source === "camera")
          track.setResolution(nextCameraResolution());
      changed();
    },
    snapshot: () => ({
      local: {
        connectionState: describeState(
          session?.connectionState$.value ?? MediaConnectionState.Initialized,
        ),
        publishing: session?.publishing ?? false,
        tracks: session?.tracks$.value?.map(trackInfo) ?? null,
        realCamera,
      },
      remotes: [...participants.values()].map(
        ({ identity, label, tracks$ }) => ({
          identity,
          label,
          tracks: tracks$.value?.map(trackInfo) ?? null,
        }),
      ),
      resolutions,
      connections: [...(session?.transports.values() ?? [])].map(
        (transport) => ({
          transport,
          state:
            session !== null && transport === session.localTransport
              ? describeState(session.connectionState$.value)
              : MediaConnectionState.Connected,
        }),
      ),
    }),
    local: {
      setConnectionState,
      dropAndReconnect(ms): void {
        setConnectionState(MediaConnectionState.Reconnecting);
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(
          () => setConnectionState(MediaConnectionState.Connected),
          ms,
        );
      },
      failNextTransport: (error) => void (nextTransportError = error),
      failNextPublish: (error) => void (nextPublishError = error),
      setCanDelegateDelayedLeave: (can) => void (canDelegateDelayedLeave = can),
      setSpeaking: (speaking, level) =>
        setSpeaking(session?.tracks$.value ?? null, speaking, level),
      async setRealCamera(on): Promise<boolean> {
        if (on !== realCamera)
          log.add(
            "host",
            "media",
            on ? "Local camera is the real camera" : "Local camera is drawn",
          );
        realCamera = on;
        const camera = session?.tracks$.value?.find(
          (track) => track.source === "camera",
        );
        // Nothing to open yet: the camera is real once it is published
        const usable = camera === undefined || camera.muted$.value;
        const shown = (await camera?.setReal(on)) ?? false;
        changed();
        return on && (usable || shown);
      },
    },
    remote: (identity, label) => remoteControl(participant(identity, label)),
  };

  function setConnectionState(state: MediaConnectionState | Error): void {
    if (session === null) return;
    log.add("remote", "media", `Local connection is ${describeState(state)}`);
    session.connectionState$.next(state);
    changed();
  }

  function participant(identity: string, label?: string): Participant {
    let existing = participants.get(identity);
    if (existing === undefined) {
      existing = {
        identity,
        label: label ?? identity,
        backendIdentity: identity,
        tracks$: new BehaviorSubject<MockTrack[] | null>(null),
        encryptionError$: new Subject(),
      };
      participants.set(identity, existing);
    } else if (label !== undefined) existing.label = label;
    return existing;
  }

  function remoteControl(remote: Participant): RemoteParticipantControl {
    const { identity, label, tracks$ } = remote;
    const track = (source: MediaSource): MockTrack | undefined =>
      tracks$.value?.find((t) => t.source === source);
    const control: RemoteParticipantControl = {
      connect(): void {
        if (tracks$.value !== null) return;
        log.add("remote", "media", `${label} connected to the SFU`);
        tracks$.next([]);
        changed();
      },
      disconnect(): void {
        if (tracks$.value === null) return;
        for (const t of tracks$.value) t.stop();
        log.add("remote", "media", `${label} disconnected from the SFU`);
        tracks$.next(null);
        changed();
      },
      publish(source, options = {}): void {
        control.connect();
        if (track(source)) return;
        log.add("remote", "media", `${label} published ${source}`, options);
        tracks$.next([
          ...tracks$.value!,
          createMockTrack({
            id: `${identity}/${source}`,
            source,
            label,
            muted: options.muted,
            resolution:
              options.resolution ??
              (source === "camera" ? nextCameraResolution() : undefined),
            encrypted: options.encrypted ?? session?.encrypted ?? false,
          }),
        ]);
        changed();
      },
      unpublish(source): void {
        const unpublished = track(source);
        if (unpublished === undefined) return;
        unpublished.stop();
        log.add("remote", "media", `${label} unpublished ${source}`);
        tracks$.next(tracks$.value!.filter((t) => t !== unpublished));
        changed();
      },
      setMuted(source, muted): void {
        const target = track(source);
        if (target === undefined) {
          // Joined without it: turning it on is its first publication
          if (!muted && tracks$.value !== null) control.publish(source);
          return;
        }
        if (target.muted$.value === muted) return;
        log.add(
          "remote",
          "media",
          `${label} ${muted ? "muted" : "unmuted"} ${source}`,
        );
        target.muted$.next(muted);
        if (muted) setSpeaking([target], false);
        changed();
      },
      setSpeaking(speaking, level): void {
        if (track("microphone") === undefined) return;
        log.add(
          "remote",
          "media",
          `${label} ${speaking ? "speaks" : "is quiet"}`,
        );
        setSpeaking(tracks$.value, speaking, level);
        changed();
      },
      setResolution(resolution, source = "camera"): void {
        const target = track(source);
        if (target === undefined || target.resolution === null) return;
        log.add(
          "remote",
          "media",
          `${label}'s ${source} is ${resolution.width}×${resolution.height}`,
        );
        target.setResolution(resolution);
        changed();
      },
      failEncryption(error): void {
        log.add(
          "remote",
          "media",
          `${label}'s media fails to decrypt: ${error}`,
        );
        remote.encryptionError$.next(error);
      },
      sendData(topic, text): void {
        log.add("remote", "data", `${label} sent data on "${topic}"`, { text });
        session?.data$.next({ senderId: remote.backendIdentity, topic, text });
      },
    };
    return control;
  }

  function createSession(
    scope: ObservableScope,
    context: MediaBackendContext,
  ): MediaBackend {
    const created: Session = {
      connectionState$: new BehaviorSubject<MediaConnectionState | Error>(
        MediaConnectionState.Initialized,
      ),
      tracks$: new BehaviorSubject<MockTrack[] | null>(null),
      publishing: false,
      transports: new Map(),
      localTransport: null,
      data$: new Subject(),
      encrypted: context.encryptionSystem.kind !== E2eeType.NONE,
    };
    session = created;
    const connections$ = new BehaviorSubject<BackendConnection[]>([]);
    const publishError$ = new BehaviorSubject<Error | null>(null);
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (ms: number, action: () => void): void => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        action();
      }, ms);
      timers.add(timer);
    };
    // One homeserver operates every SFU of a scenario: the local user's
    const serverName = context.ownMembershipIdentity.userId.replace(
      /^[^:]*:/,
      "",
    );
    const localConnection$ = new BehaviorSubject<BackendConnection | undefined>(
      undefined,
    );
    const updateConnections = (): void => {
      const connections = [...created.transports.values()].map(
        (transport): BackendConnection => {
          const local = transport === created.localTransport;
          const state = local
            ? created.connectionState$.value
            : MediaConnectionState.Connected;
          return {
            transport,
            serverName,
            state,
            quality: null,
            resolved:
              state === MediaConnectionState.Connected
                ? {
                    type: "livekit",
                    url: "wss://sfu.scenario.example",
                    token: "scenario",
                    roomAlias: context.roomId,
                    identity: localIdentity(context),
                  }
                : undefined,
          };
        },
      );
      connections$.next(connections);
      localConnection$.next(
        connections.find(
          ({ transport }) => transport === created.localTransport,
        ),
      );
    };
    created.connectionState$.pipe(scope.bind()).subscribe(updateConnections);

    scope.onEnd(() => {
      for (const timer of timers) clearTimeout(timer);
      clearTimeout(reconnectTimer);
      for (const track of created.tracks$.value ?? []) track.stop();
      log.add("app", "media", "Left the SFU");
      if (session === created) session = null;
      changed();
    });

    const addLocalTrack = (
      source: MediaSource,
      muted = false,
      { track: deviceTrack, processor }: Partial<HandedOverTrack> = {},
    ): MockTrack => {
      const track = createMockTrack({
        id: `local/${source}`,
        source,
        label: localLabel,
        muted,
        encrypted: created.encrypted,
        resolution: source === "camera" ? nextCameraResolution() : undefined,
        deviceTrack,
        processor,
        real: source === "camera" && realCamera,
        onControl: (what, detail) => {
          log.add("app", "media", `Local ${source} ${what}`, detail);
          changed();
        },
      });
      created.tracks$.next([
        ...(created.tracks$.value ?? []).filter((t) => t.source !== source),
        track,
      ]);
      return track;
    };

    const publishNow = (request: PublishRequest): MockTrack => {
      log.add("app", "media", `Published ${request.source}`, {
        ...request,
        processor: undefined,
      });
      const track = addLocalTrack(request.source);
      if (request.source === "camera" && request.processor)
        track.setProcessor(request.processor).catch(() => {
          // Logged by the track; the camera is published unprocessed
        });
      if (request.source === "screenShare" && request.audio !== false)
        addLocalTrack("screenShareAudio");
      changed();
      return track;
    };

    const connect = (): void => {
      created.connectionState$.next(MediaConnectionState.Connecting);
      later(connectStepMs, () => {
        created.tracks$.next([]);
        if (Array.isArray(context.publish))
          for (const request of context.publish) publishNow(request);
        else
          for (const [source, handedOver] of context.publish.takeTracks()) {
            log.add("app", "media", `Published the lobby's ${source}`);
            addLocalTrack(source, handedOver.muted, handedOver);
          }
        log.add("remote", "media", "Local connection is connected");
        created.connectionState$.next(MediaConnectionState.Connected);
        changed();
      });
    };

    return {
      transportTypes: ["livekit"],
      async prepareLocalTransport(transport) {
        created.localTransport = transport;
        created.transports.set(sfuOf(transport), transport);
        created.connectionState$.next(MediaConnectionState.Preparing);
        log.add("app", "media", "Asked the SFU for a token", transport);
        changed();
        await new Promise<void>((resolve) => later(connectStepMs, resolve));
        if (nextTransportError !== null) {
          const error = nextTransportError;
          nextTransportError = null;
          log.add("remote", "media", `The SFU refused: ${error.message}`);
          throw error;
        }
        connect();
        return { canDelegateDelayedLeave };
      },
      async delegateDelayedLeave(delayId) {
        log.add("app", "media", "Handed the delayed leave to the SFU", {
          delayId,
        });
        return Promise.resolve();
      },
      local: {
        mediaConnection$: localConnection$,
        tracks$: created.tracks$ as unknown as Behavior<SdkTrack[] | null>,
        encryptionError$: new Subject(),
        publishError$,
        setPublishing(publishing): void {
          if (publishing === created.publishing) return;
          created.publishing = publishing;
          log.add(
            "app",
            "media",
            publishing ? "Local tracks go upstream" : "Local tracks are paused",
          );
          changed();
        },
        async publish(request) {
          // Applied once the connection carries a local participant
          await firstValueFrom(
            created.tracks$.pipe(filter((tracks) => tracks !== null)),
          );
          if (nextPublishError !== null) {
            const error = nextPublishError;
            nextPublishError = null;
            publishError$.next(publishError$.value ?? error);
            log.add("remote", "media", `Publishing failed: ${error.message}`);
            throw error;
          }
          return publishNow(request) as unknown as SdkTrack;
        },
        async unpublish(source) {
          const sources =
            source === "screenShare" ? [source, "screenShareAudio"] : [source];
          const tracks = created.tracks$.value ?? [];
          for (const track of tracks)
            if (sources.includes(track.source)) track.stop();
          created.tracks$.next(
            tracks.filter((track) => !sources.includes(track.source)),
          );
          log.add("app", "media", `Unpublished ${source}`);
          changed();
          return Promise.resolve();
        },
      },
      mediaFor(memberScope, member: RTCMember) {
        const remote = participant(
          `${member.userId}:${member.deviceId}`,
          member.displayName$.value,
        );
        remote.backendIdentity = member.backendIdentities[0] ?? remote.identity;
        // The entry of `connections$` for the SFU the member is on
        const connection$ = new BehaviorSubject<BackendConnection | undefined>(
          undefined,
        );
        let sfu: string | undefined;
        const pick = (): void => {
          const next = connections$.value.find(
            ({ transport }) => sfuOf(transport) === sfu,
          );
          if (next !== connection$.value) connection$.next(next);
        };
        member.mediaConnection$
          .pipe(memberScope.bind())
          .subscribe((connection) => {
            sfu = connection && sfuOf(connection.transport);
            if (connection === undefined || created.transports.has(sfu!))
              return pick();
            created.transports.set(sfu!, connection.transport);
            updateConnections();
            changed();
          });
        connections$.pipe(memberScope.bind()).subscribe(pick);
        return {
          media: {
            tracks$: remote.tracks$ as unknown as Behavior<SdkTrack[] | null>,
            encryptionError$: remote.encryptionError$,
          },
          connection$,
        };
      },
      connections$,
      setReceiveVideo(receive): void {
        log.add(
          "app",
          "media",
          receive ? "Receives every remote video" : "Receives no remote camera",
        );
      },
      async setAudioOutputDeviceId(deviceId) {
        log.add("app", "media", "Changed the audio output", { deviceId });
        return Promise.resolve();
      },
      async sendData(topic, text) {
        log.add("app", "data", `Sent data on "${topic}"`, { text });
        return Promise.resolve();
      },
      data$: created.data$,
    };
  }
}

function setSpeaking(
  tracks: MockTrack[] | null,
  speaking: boolean,
  level = 0.6,
): void {
  const microphone = tracks?.find((track) => track.source === "microphone");
  if (microphone === undefined) return;
  microphone.isActive$.next(speaking && !microphone.muted$.value);
  microphone.audioLevel$.next(microphone.isActive$.value ? level : 0);
}

function trackInfo(track: MockTrack): TrackInfo {
  return {
    source: track.source,
    muted: track.muted$.value,
    speaking: track.isActive$.value,
    encrypted: track.encrypted,
    resolution: track.resolution,
    processor: track.processorName,
  };
}

/**
 * Which SFU a transport names. Memberships of the same SFU differ in what else
 * they carry, so the transport object itself does not say.
 */
function sfuOf(transport: Transport): string {
  const url: unknown = transport.livekit_service_url ?? transport.url;
  return typeof url === "string" ? url : JSON.stringify(transport);
}

function describeState(state: MediaConnectionState | Error): string {
  return state instanceof Error ? `failed (${state.message})` : state;
}

function localIdentity({ ownMembershipIdentity }: MediaBackendContext): string {
  return `${ownMembershipIdentity.userId}:${ownMembershipIdentity.deviceId}`;
}
