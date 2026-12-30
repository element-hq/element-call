/*
Copyright 2025 Element Creations Ltd.
Copyright 2023, 2024, 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type AudioCaptureSettings,
  type Behavior,
  constant,
  type EncryptionSystem,
  generateItems,
  type LocalAudioMediaTrack,
  type LocalRTCMember,
  type LocalVideoMediaTrack,
  type RTCParticipation,
  type ObservableScope,
  pauseWhen,
  type PublishRequest,
  type RemoteRTCMember,
  trackBySource$,
  type VideoCaptureSettings,
  type VideoProcessor,
  mapScoped,
} from "@element-hq/matrixrtc-sdk";
import {
  KnownMembership,
  type MatrixClient,
  type Room as MatrixRoom,
  type RoomMember,
  RoomStateEvent,
} from "matrix-js-sdk";
import { logger as rootLogger } from "matrix-js-sdk/lib/logger";
import {
  BehaviorSubject,
  combineLatest,
  distinctUntilChanged,
  filter,
  firstValueFrom,
  fromEvent,
  map,
  merge,
  NEVER,
  type Observable,
  of,
  pairwise,
  race,
  scan,
  startWith,
  Subject,
  switchMap,
  switchScan,
  take,
  tap,
  throttleTime,
  timer,
  takeUntil,
} from "rxjs";

import { PosthogAnalytics } from "../../analytics/PosthogAnalytics.ts";
import { type CallReconnectingReason } from "../../analytics/PosthogEvents";
import {
  createLowBandwidthIndicatorViewModel,
  type LowBandwidthIndicatorViewModel,
} from "../../components/LowBandwidthIndicatorViewModel.ts";
import {
  createPoorConnectionHintViewModel,
  type PoorConnectionHintViewModel,
} from "../../components/PoorConnectionHintViewModel.ts";
import { setPipEnabled$ } from "../../controls";
import { type HostBridge, nullHostBridge } from "../../HostBridge";
import { isFirefox, platform } from "../../Platform";
import { type ProfileClientParts } from "../../profile/useProfile.ts";
import { type ClientRageshakeParts } from "../../rageshake/collect.ts";
import {
  type RaisedHandInfo,
  type ReactionInfo,
  type ReactionOption,
} from "../../reactions";
import {
  duplicateTiles,
  playReactionsSound,
  showReactions,
} from "../../settings";
import { HeaderStyle, type UrlParams } from "../../UrlParams";
import { shallowEquals as arrayShallowEquals } from "../../utils/array";
import {
  type ElementCallError,
  fromMatrixRTCError,
  UnknownCallError,
} from "../../utils/errors.ts";
import { createToggle$ } from "../../utils/observable";
import {
  type AudioControlsModalViewModel,
  createAudioControlsModalViewModel$,
} from "../AudioControlsModalViewModel.ts";
import { type BackgroundEffectsState } from "../BackgroundEffects";
import {
  createDeveloperToolsModalViewModel$,
  type DeveloperToolsClientParts,
  type DeveloperToolsModalViewModel,
} from "../DeveloperToolsModalViewModel.ts";
import {
  createFeedbackModalViewModel,
  type FeedbackModalViewModel,
} from "../FeedbackModalViewModel.ts";
import { createFloatingTile } from "../FloatingTile.ts";
import { gridLikeLayout } from "../GridLikeLayout";
import {
  layoutShallowEquals,
  type Layout,
  type LayoutMedia,
  type WindowMode,
} from "../layout-types.ts";
import {
  chooseSpotlightSpeaker,
  computeLayoutMedia,
  computeSpotlight,
  type OneOnOneMedia,
} from "../layoutMedia.ts";
import {
  type LayoutSwitchViewModel,
  createLayoutSwitchViewModel,
} from "../LayoutSwitchViewModel.ts";
import {
  followDevice,
  followMuteState,
  followProcessor,
  type TrackSupply,
} from "../localMediaControls";
import { type LocalUserMediaViewModel } from "../media/LocalUserMediaViewModel.ts";
import { type MediaViewModel } from "../media/MediaViewModel.ts";
import { type RemoteUserMediaViewModel } from "../media/RemoteUserMediaViewModel.ts";
import {
  createRingingMedia,
  type RingingMediaViewModel,
} from "../media/RingingMediaViewModel.ts";
import { type ScreenShareViewModel } from "../media/ScreenShareViewModel.ts";
import { type UserMediaViewModel } from "../media/UserMediaViewModel.ts";
import {
  createWrappedUserMedia,
  type WrappedUserMediaViewModel,
} from "../media/WrappedUserMediaViewModel.ts";
import { type MediaDevices } from "../MediaDevices";
import { type MuteStates } from "../MuteStates";
import { oneOnOneDesktopLayout } from "../OneOnOneDesktopLayout";
import { oneOnOneMobileLayout } from "../OneOnOneMobileLayout";
import { pipLayout } from "../PipLayout";
import {
  createPreferencesModalViewModel,
  type PreferencesModalViewModel,
} from "../PreferencesModalViewModel.ts";
import {
  createProfileModalViewModel,
  type ProfileModalViewModel,
} from "../ProfileModalViewModel.ts";
import {
  createRageshakeModalViewModel,
  type RageshakeModalViewModel,
} from "../RageshakeModalViewModel.ts";
import {
  createServiceInterruptionsViewModel,
  mediaInterrupted,
  type ServiceInterruptionsViewModel,
} from "../ServiceInterruptionsViewModel.ts";
import { spotlightExpandedLayout } from "../SpotlightExpandedLayout";
import { TileStore } from "../TileStore";
import { type GridTileViewModel } from "../TileViewModel.ts";
import {
  createVideoControlsModalViewModel,
  type VideoControlsModalViewModel,
} from "../VideoControlsModalViewModel.ts";
import {
  type AutoLeaveReason,
  type CallNotificationWrapper,
  createCallNotificationLifecycle$,
  createReceivedDecline$,
} from "./CallNotificationLifecycle.ts";
import { createFunctionalMembers$ } from "./FunctionalMembers.ts";
import { createReconnectingReason$ } from "./reconnectingReason";

/** How a call captures and encodes the tracks it publishes. */
export interface CaptureSettings {
  audio?: AudioCaptureSettings;
  camera?: VideoCaptureSettings;
  screenShare?: VideoCaptureSettings;
}

/**
 * What to publish for a microphone or camera: the device the user picked, the
 * host's capture settings and, for the camera, the video processor, so that
 * the track starts with it rather than letting the room through while it is
 * built.
 */
export function publishRequest(
  source: "microphone" | "camera",
  mediaDevices: MediaDevices,
  capture: CaptureSettings,
  processor?: VideoProcessor,
): PublishRequest {
  return source === "microphone"
    ? {
        source,
        deviceId: mediaDevices.audioInput.selected$.value?.id,
        capture: capture.audio,
      }
    : {
        source,
        deviceId: mediaDevices.videoInput.selected$.value?.id,
        capture: capture.camera,
        ...(processor && { processor }),
      };
}

/**
 * What the participation publishes at the join: the sources whose mute switch
 * is on and whose device is not denied.
 */
export function initialPublishRequests(
  muteStates: MuteStates,
  mediaDevices: MediaDevices,
  capture: CaptureSettings,
  effects?: BackgroundEffectsState,
): PublishRequest[] {
  const { microphone, camera } = mediaDevices.permissions;
  const requests: PublishRequest[] = [];
  if (muteStates.audio.enabled$.value && !microphone.denied$.value)
    requests.push(publishRequest("microphone", mediaDevices, capture));
  // Left out while the processor is prepared; the call publishes it after
  if (
    muteStates.video.enabled$.value &&
    !camera.denied$.value &&
    effects?.wait !== "preparing"
  )
    requests.push(
      publishRequest("camera", mediaDevices, capture, effects?.processor),
    );
  return requests;
}

/**
 * What the call is made of: the room, the participation, the devices, the
 * things with no sensible default. How the host wants it to behave is in
 * {@link CallViewModelOptions} instead.
 */
export interface CallViewModelProps {
  rtcParticipation: RTCParticipation;
  /** A call is permanently tied to a single Matrix room. */
  matrixRoom: Pick<
    MatrixRoom,
    | "roomId"
    | "getMembersWithMembership"
    | "_unstable_getStickyEvents"
    | "getLiveTimeline"
    | "on"
    | "off"
  >;
  client: Pick<MatrixClient, "getUserId" | "getDeviceId"> &
    ClientRageshakeParts &
    ProfileClientParts &
    DeveloperToolsClientParts;
  mediaDevices: MediaDevices;
  muteStates: MuteStates;
  encryptionSystem: EncryptionSystem;
  /**
   * The size of the space the call is drawn in: the page when Element Call
   * owns it, or the container a host mounted it in when it is a component.
   * The layout — whether the call is shown full size, flat, narrow or as a
   * picture-in-picture — follows this rather than the size of the window, so
   * that a component shrunk by its host adapts even though the window has not
   * changed.
   */
  viewSize$: Behavior<{ width: number; height: number }>;
  handsRaisedSubject$: Behavior<Record<string, RaisedHandInfo>>;
  reactionsSubject$: Behavior<Record<string, ReactionInfo>>;
}

/**
 * How the host wants the call to behave. Every field is optional and defaults
 * to what standalone Element Call does, so `{}` is a working standalone call.
 * What the call is made of is in {@link CallViewModelProps} instead. A test
 * that wants to replace behaviour mocks the dependency it comes from rather
 * than adding an option here.
 */
export interface CallViewModelOptions {
  /**
   * How our tracks are captured and encoded; the browser's and LiveKit's
   * defaults otherwise.
   */
  capture?: CaptureSettings;
  /** The background effects state (preparing, supported...) including the processor itself. */
  backgroundEffectsState$?: Behavior<BackgroundEffectsState>;
  /**
   * The application hosting Element Call, which can ask it to hang up and wants
   * to know when the user joins or leaves. Defaults to no host.
   */
  hostBridge?: HostBridge;
  /** The style of header to show. Defaults to {@link HeaderStyle.Standard}. */
  header?: HeaderStyle;
  /** Whether the call controls should be shown. Defaults to true. */
  showControls?: boolean;
  /** Whether to hide the screen-sharing button. Defaults to false. */
  hideScreensharing?: boolean;
  /**
   * Whether the host routes the audio itself, outside the browser, so that
   * the selected output device is never handed to the client. Defaults to
   * false.
   */
  controlledAudioDevices?: boolean;
  autoLeaveWhenOthersLeft?: boolean;
  /**
   * If the call is started in a way where we want it to behave like a telephone usecase
   * If we sent a notification event, we want the ui to show a ringing state
   */
  waitForCallPickup?: boolean;
  /**
   * The call notification the client sent with its join, for the ringing UI.
   * Defaults to none sent.
   */
  sentCallNotification$?: Observable<CallNotificationWrapper | null>;
}

/**
 * The options {@link createCallViewModel$} takes from the parameters Element
 * Call was started with.
 *
 * Callers share this rather than picking the fields out themselves. The
 * defaults on {@link CallViewModelOptions} describe a standalone Element Call,
 * so a widget or component caller that misses one does not get an error — it
 * quietly gets standalone behaviour instead.
 *
 * Note `autoLeaveWhenOthersLeft` and `waitForCallPickup` are deliberately not
 * here: unlike these, the view model never read them from the parameters
 * itself, so they remain the caller's decision.
 */
export function callViewModelOptionsFromParams(
  params: UrlParams,
): Pick<
  CallViewModelOptions,
  "header" | "showControls" | "hideScreensharing" | "controlledAudioDevices"
> {
  return {
    header: params.header,
    showControls: params.showControls,
    hideScreensharing: params.hideScreensharing,
    controlledAudioDevices: params.controlledAudioDevices,
  };
}

// Do not play any sounds if the participant count has exceeded this
// number.
export const MAX_PARTICIPANT_COUNT_FOR_SOUND = 8;
export const THROTTLE_SOUND_EFFECT_MS = 500;

// How long the footer should be shown for when hovering over or interacting
// with the interface
const showFooterMs = 4000;

interface LayoutScanState {
  layout: Layout | null;
  tiles: TileStore;
}

/**
 * The return of createCallViewModel$
 * this interface represents the root source of data for the call view.
 * They are a list of observables and objects containing observables to allow for a very granular update mechanism.
 *
 * This allows to have one huge call view model that represents the entire view without a unnecessary amount of updates.
 *
 * (Mocking this interface should allow building a full view in all states.)
 */
export interface CallViewModel {
  // lifecycle
  autoLeave$: Observable<AutoLeaveReason>;
  /**
   * View model for info relating to ringing, timing out, calling back, etc.
   */
  ringingVm$: Behavior<RingingMediaViewModel | undefined>;
  /**
   * Which visual element the ringing status should be shown in.
   */
  ringingStatusLocation: "app_bar" | "tile";
  /** Observable that emits when the user should leave the call (hangup pressed, widget action, error).
   * THIS DOES NOT LEAVE THE CALL YET. The only way to leave the call (send the hangup event) is
   *  - by ending the scope
   *  - or calling requestDisconnect
   *
   * TODO: it seems more reasonable to add a leave() method (that calls requestDisconnect) that will then update leave$ and remove the hangup pattern
   */
  leave$: Observable<"user" | AutoLeaveReason>;
  /** Call to initiate hangup. Use in conbination with reconnection state track the async hangup process. */
  hangup: () => void;

  /** Leaves the participation. The leave can then be observed via `leave$`. */
  leave: () => void;
  // screen sharing
  /**
   * Callback to toggle screen sharing. If undefined, screen sharing is not
   * possible on this platform.
   */
  toggleScreenSharing: (() => void) | undefined;
  /**
   * Whether we are sharing our screen.
   */
  sharingScreen$: Behavior<boolean>;
  /**
   * Whether screen sharing is temporarily unavailable, and if so, why.
   */
  screenSharingUnavailable$: Behavior<
    { reason: "low_bandwidth_mode" | "service_interruption" } | undefined
  >;
  /**
   * The last error from toggling screen sharing, until dismissed.
   */
  screenShareError$: Behavior<Error | undefined>;
  dismissScreenShareError: () => void;

  // UI interactions
  /**
   * Callback for when the user taps the call view.
   */
  tapScreen: () => void;
  /**
   * Callback for when the user taps the call's controls.
   */
  tapControls: () => void;
  /**
   * Callback for when the user hovers over the call view.
   */
  hoverScreen: () => void;
  /**
   * Callback for when the user stops hovering over the call view.
   */
  unhoverScreen: () => void;

  // errors
  /**
   * If there is a configuration error with the call (e.g. misconfigured E2EE).
   * This is a fatal error that prevents the call from being created/joined.
   * Should render a blocking error screen.
   */
  fatalError$: Behavior<ElementCallError | null>;

  // participants and counts
  /**
   * The number of participants currently in the call.
   *
   *  - Each participant has a corresponding MatrixRTC membership state event
   *  - There can be multiple participants for one Matrix user if they join from
   *    multiple devices.
   */
  participantCount$: Behavior<number>;
  /**
   * Whether the call has grown large enough that MatrixRTC has stopped rotating the media
   * encryption key. While this is true the key in use is still shared with new joiners, but no new
   * key is generated when someone joins or leaves.
   */
  keyRotationSuppressed$: Behavior<boolean>;
  /**
   * Low bandwidth mode:
   * - true: no remote camera is received, and screen shares come at their
   *   lowest layer.
   * - false: every remote video is received in full.
   * Off when the call starts, including a call joined again after an error.
   */
  lowBandwidth$: Behavior<boolean>;
  setLowBandwidth: (enabled: boolean) => void;
  /** The local member, once our membership has been seen in the room. */
  localMember$: Behavior<LocalRTCMember | null>;
  /** Our own camera track, while one is published. */
  camera$: Behavior<LocalVideoMediaTrack | undefined>;
  remoteMembers$: Behavior<RemoteRTCMember[]>;
  /** List of participants raising their hand */
  handsRaised$: Behavior<Record<string, RaisedHandInfo>>;
  /** List of reactions. Keys are: membership.membershipId (currently predefined as: `${membershipEvent.userId}:${membershipEvent.deviceId}`)*/
  reactions$: Behavior<Record<string, ReactionOption>>;
  /**
   * Whether reactions are temporarily unavailable.
   */
  reactionsUnavailable$: Behavior<boolean>;

  // sounds and events
  joinSoundEffect$: Observable<void>;
  leaveSoundEffect$: Observable<void>;
  /**
   * Emits an event every time a new hand is raised in
   * the call.
   */
  newHandRaised$: Observable<{ value: number; playSounds: boolean }>;
  /**
   * Emits an event every time a new screenshare is started in
   * the call.
   */
  newScreenShare$: Observable<{ value: number; playSounds: boolean }>;
  /**
   * Emits an array of reactions that should be played.
   */
  audibleReactions$: Observable<string[]>;
  /**
   * Emits an array of reactions that should be visible on the screen.
   */
  // DISCUSSION move this into a reaction file
  visibleReactions$: Behavior<
    { sender: string; emoji: string; startX: number }[]
  >;

  /**
   * The layout of tiles in the call interface.
   */
  layout$: Behavior<Layout>;
  /**
   * The current generation of the tile store, exposed for debugging purposes.
   */
  tileStoreGeneration$: Behavior<number>;
  showSpotlightIndicators$: Behavior<boolean>;
  showSpeakingIndicators$: Behavior<boolean>;
  showNameTags$: Behavior<boolean>;
  spotlightExpanded$: Behavior<boolean>;
  toggleSpotlightExpanded$: Behavior<(() => void) | undefined>;
  layoutSwitchVm$: Behavior<LayoutSwitchViewModel | undefined>;

  // header/footer visibility
  showHeader$: Behavior<boolean>;
  showFooter$: Behavior<boolean>;
  /**
   * Whether the call layout should be displayed edge-to-edge, with the footer
   * and header as overlays.
   */
  edgeToEdge$: Behavior<boolean>;

  /**
   * Whether modals such as settings and reactions should be accessible at all.
   */
  showModals$: Behavior<boolean>;

  feedbackModal: { show: () => void; vm: FeedbackModalViewModel } | undefined;
  rageshakeModal: { show: () => void; vm: RageshakeModalViewModel };
  audioControlsModal: {
    show: () => void;
    vm$: Behavior<AudioControlsModalViewModel>;
  };
  videoControlsModal: { show: () => void; vm: VideoControlsModalViewModel };
  profileModal: { show: () => void; vm: ProfileModalViewModel } | undefined;
  preferencesModal: { show: () => void; vm: PreferencesModalViewModel };
  developerToolsModal$: Behavior<
    | {
        show: () => void;
        vm: DeveloperToolsModalViewModel;
      }
    | undefined
  >;

  // audio routing
  /**
   * Whether audio is currently being output through the earpiece.
   */
  earpieceMode$: Behavior<boolean>;
  /**
   * Callback to toggle between the earpiece and the loudspeaker.
   *
   * This will be `undefined` in case the target does not exist in the list of
   * available audio outputs.
   */
  audioOutputSwitcher$: Behavior<
    | {
        targetOutput: "earpiece" | "speaker";
        switch: () => void;
      }
    | undefined
  >;

  announcements$: Observable<
    "low_bandwidth_mode" | "poor_connection" | "service_interruptions"
  >;
  lowBandwidthIndicatorVm$: Behavior<
    LowBandwidthIndicatorViewModel | undefined
  >;
  poorConnectionHintVm$: Behavior<PoorConnectionHintViewModel | undefined>;
  serviceInterruptionsVm$: Behavior<ServiceInterruptionsViewModel | undefined>;
}

/**
 * A view model providing all the application logic needed to show the in-call
 * UI (may eventually be expanded to cover the lobby and feedback screens in the
 * future).
 *
 * The slot and the participation — memberships, transports, media — are the
 * SDK's; this adds everything that makes it a call.
 */
export function createCallViewModel$(
  scope: ObservableScope,
  {
    rtcParticipation,
    matrixRoom,
    client,
    mediaDevices,
    muteStates,
    encryptionSystem,
    viewSize$,
    handsRaisedSubject$,
    reactionsSubject$,
  }: CallViewModelProps,
  options: CallViewModelOptions = {},
): CallViewModel {
  const logger = rootLogger.getChild("[CallViewModel]");
  const userId = client.getUserId();
  const deviceId = client.getDeviceId();
  if (!(userId && deviceId))
    throw new UnknownCallError(new Error("userId and deviceId are required"));

  // Defaults match what the URL parameters resolve to outside of widget mode,
  // so that callers which don't care (chiefly tests) behave as they always have.
  const {
    hostBridge = nullHostBridge,
    header = HeaderStyle.Standard,
    showControls = true,
    hideScreensharing = false,
    sentCallNotification$ = of(null),
    controlledAudioDevices = false,
  } = options;

  const {
    capture = {},
    backgroundEffectsState$ = constant<BackgroundEffectsState>({
      supported: false,
      processor: undefined,
    }),
  } = options;
  const videoProcessor$ = scope.behavior(
    backgroundEffectsState$.pipe(map(({ processor }) => processor)),
  );
  // Resolves once it is known whether the processor builds
  const processorKnown = async (): Promise<unknown> =>
    firstValueFrom(
      backgroundEffectsState$.pipe(filter(({ wait }) => wait !== "preparing")),
    );
  const localTracks$ = scope.behavior<
    (LocalAudioMediaTrack | LocalVideoMediaTrack)[]
  >(
    rtcParticipation.localMember$.pipe(
      switchMap((member) => member?.tracks$ ?? of(undefined)),
      map((tracks) => tracks ?? []),
    ),
  );
  // Our own tracks, which carry the controls remote ones lack
  const microphone$ = trackBySource$(
    scope,
    localTracks$,
    "microphone",
  ) as Behavior<LocalAudioMediaTrack | undefined>;
  const camera$ = trackBySource$(scope, localTracks$, "camera") as Behavior<
    LocalVideoMediaTrack | undefined
  >;
  const screenShare$ = trackBySource$(
    scope,
    localTracks$,
    "screenShare",
  ) as Behavior<LocalVideoMediaTrack | undefined>;

  const processorAttached = followProcessor(
    scope,
    camera$,
    videoProcessor$,
    logger,
  );

  // A camera turned on waits for its processor to be known, then to be on
  // the track: LiveKit restarts the track with whatever processor it has then.
  const cameraReady = async (): Promise<void> => {
    await processorKnown();
    await processorAttached();
  };
  const supply = (source: "microphone" | "camera"): TrackSupply => ({
    publish: async () =>
      rtcParticipation.publish(
        publishRequest(
          source,
          mediaDevices,
          capture,
          source === "camera" ? videoProcessor$.value : undefined,
        ),
      ),
    ready: source === "camera" ? cameraReady : undefined,
  });
  followMuteState(
    scope,
    muteStates.audio,
    microphone$,
    supply("microphone"),
    mediaDevices.permissions.microphone,
    "microphone",
    logger,
  );
  followMuteState(
    scope,
    muteStates.video,
    camera$,
    supply("camera"),
    mediaDevices.permissions.camera,
    "camera",
    logger,
  );
  followDevice(
    scope,
    microphone$,
    mediaDevices.audioInput,
    "microphone",
    logger,
  );
  followDevice(scope, camera$, mediaDevices.videoInput, "camera", logger);

  // A camera wanted at the join was left out of it while the processor was
  // prepared (see initialPublishRequests), and is published once that is known
  if (
    backgroundEffectsState$.value.wait === "preparing" &&
    muteStates.video.enabled$.value
  )
    processorKnown()
      .then(async () => {
        if (camera$.value !== undefined || !muteStates.video.enabled$.value)
          return;
        await rtcParticipation.publish(
          publishRequest(
            "camera",
            mediaDevices,
            capture,
            videoProcessor$.value,
          ),
        );
      })
      .catch((e) => {
        logger.error("Failed to publish the camera", e);
      });

  // The output device follows the selection onto the client the same way. A
  // host that routes audio itself picks the output outside the browser, so the
  // client is left alone
  if (!controlledAudioDevices)
    mediaDevices.audioOutput.selected$
      .pipe(scope.bind())
      .subscribe((selected) => {
        if (selected === undefined) return;
        rtcParticipation.setAudioOutputDeviceId(selected.id).catch((e) => {
          logger.error("Failed to switch the audio output device", e);
        });
      });

  const lowBandwidth$ = new BehaviorSubject(false);
  const setLowBandwidth = (enabled: boolean): void =>
    lowBandwidth$.next(enabled);
  lowBandwidth$
    .pipe(scope.bind())
    .subscribe((enabled) => rtcParticipation.setReceiveVideo(!enabled));
  // The camera is held off meanwhile, and comes back as the user last chose it
  muteStates.video.followForceMuteTemp(scope, lowBandwidth$);

  const members$ = scope.behavior<(LocalRTCMember | RemoteRTCMember)[]>(
    combineLatest(
      [rtcParticipation.localMember$, rtcParticipation.remoteMembers$],
      (local, remote) => (local === null ? remote : [local, ...remote]),
    ),
  );

  const matrixRoomMembers$ = scope.behavior(
    fromEvent(matrixRoom, RoomStateEvent.Members).pipe(
      map(() => roomMembers(matrixRoom)),
    ),
    roomMembers(matrixRoom),
  );
  const functionalMembers$ = createFunctionalMembers$(scope, matrixRoom);
  const humanRoomMembers$ = scope.behavior(
    combineLatest([matrixRoomMembers$, functionalMembers$]).pipe(
      map(([members, functional]) =>
        members.filter((m) => !functional.has(m.userId)),
      ),
    ),
  );

  const localConnection$ = scope.behavior(
    rtcParticipation.localMember$.pipe(
      switchMap((member) => member?.mediaConnection$ ?? of(undefined)),
    ),
  );

  // TODO if we are in "unknown" state we need a loading rendering (or empty screen)
  // Otherwise it looks like we already connected and only than the ringing starts which is weird.
  const { ringAttempts$, autoLeave$ } = createCallNotificationLifecycle$({
    scope,
    memberUserIds$: scope.behavior(
      members$.pipe(map((members) => members.map((m) => m.userId))),
    ),
    humanRoomMemberUserIds$: scope.behavior(
      humanRoomMembers$.pipe(map((members) => members.map((m) => m.userId))),
    ),
    sentCallNotification$,
    receivedDecline$: createReceivedDecline$(matrixRoom),
    options,
    localUser: { userId, deviceId },
  });

  const reconnectingReason$ = createReconnectingReason$(
    scope,
    rtcParticipation,
  );
  const reconnecting$ = scope.behavior(
    reconnectingReason$.pipe(map((reason) => reason !== null)),
  );

  const groupCall$ = scope.behavior(
    combineLatest(
      [members$, functionalMembers$],
      (members, functional) =>
        new Set(
          members
            .map((m) => m.userId)
            .filter((userId) => !functional.has(userId)),
        ).size > 2,
    ),
  );

  const handsRaised$ = scope.behavior(
    handsRaisedSubject$.pipe(pauseWhen(reconnecting$)),
  );

  const reactions$ = scope.behavior(
    reactionsSubject$.pipe(
      map((v) =>
        Object.fromEntries(
          Object.entries(v).map(([a, { reactionOption }]) => [
            a,
            reactionOption,
          ]),
        ),
      ),
      pauseWhen(reconnecting$),
    ),
  );

  const reactionsUnavailable$ = scope.behavior(
    rtcParticipation.state$.pipe(map((state) => state.kind !== "connected")),
  );

  /**
   * List of user media (camera feeds) that we want tiles for.
   */
  const userMedia$ = scope.behavior<WrappedUserMediaViewModel[]>(
    combineLatest([members$, duplicateTiles.value$]).pipe(
      // Generate a collection of user media from the list of members, whether
      // their media is present or still missing.
      generateItems(
        "CallViewModel userMedia$",
        function* ([members, duplicateTiles]) {
          for (const member of members) {
            const mediaId = `${member.userId}:${member.deviceId}`;
            // A device that rejoins after an improper leave has two
            // memberships until the stale one expires, so the key is the
            // membership's own id, which the backend identity no longer
            // tells apart
            for (let dup = 0; dup < 1 + duplicateTiles; dup++) {
              yield {
                keys: [dup, mediaId, member.memberId],
                data: member,
              };
            }
          }
        },
        (scope, member$, dup, mediaId, _memberId) => {
          const member = member$.value;
          return createWrappedUserMedia(scope, {
            id: `${mediaId}:${dup}`,
            userId: member.userId,
            rtcBackendIdentity: member.rtcBackendIdentity,
            member,
            encryptionSystem,
            transport$: scope.behavior(
              member.mediaConnection$.pipe(
                map((connection) => connection?.transport),
              ),
            ),
            mediaDevices,
            reconnectingReason$,
            pretendToBeDisconnected$: reconnecting$,
            videoPaused$: lowBandwidth$,
            displayName$: member.displayName$,
            mxcAvatarUrl$: member.avatarUrl$,
            handRaised$: scope.behavior(
              handsRaised$.pipe(map((v) => v[mediaId]?.time)),
            ),
            reaction$: scope.behavior(reactions$.pipe(map((v) => v[mediaId]))),
          });
        },
      ),
    ),
  );

  const ringingMedia$ = scope.behavior<RingingMediaViewModel | undefined>(
    ringAttempts$.pipe(
      switchMap(({ intent, recipient, outcome$ }) =>
        outcome$.pipe(
          startWith("ringing" as const),
          generateItems(
            "CallViewModel ringingMedia$",
            function* (pickupState) {
              if (pickupState !== "accept")
                yield { keys: [intent, recipient], data: pickupState };
            },
            (scope, pickupState$, intent, userId) => {
              const member$ = matrixRoomMembers$.pipe(
                map((members) => members.find((m) => m.userId === userId)),
              );
              return createRingingMedia({
                id: `ringing:${userId}`,
                userId,
                displayName$: scope.behavior(
                  member$.pipe(map((m) => m?.rawDisplayName || userId)),
                ),
                mxcAvatarUrl$: scope.behavior(
                  member$.pipe(map((m) => m?.getMxcAvatarUrl())),
                ),
                pickupState$,
                intent,
              });
            },
          ),
          map(([media]) => media),
        ),
      ),
      startWith(undefined),
    ),
  );

  const screenShares$ = scope.behavior<ScreenShareViewModel[]>(
    userMedia$.pipe(
      switchMap((userMedia) =>
        userMedia.length === 0
          ? of([])
          : combineLatest(
              userMedia.map((m) => m.screenShares$),
              (...screenShares) => screenShares.flat(1),
            ),
      ),
    ),
  );

  const joinSoundEffect$ = userMedia$.pipe(
    pairwise(),
    filter(
      ([prev, current]) =>
        current.length <= MAX_PARTICIPANT_COUNT_FOR_SOUND &&
        current.length > prev.length,
    ),
    map(() => {}),
    throttleTime(THROTTLE_SOUND_EFFECT_MS),
  );

  /**
   * The number of participants currently in the call.
   *
   *  - Each participant has a corresponding MatrixRTC membership state event
   *  - There can be multiple participants for one Matrix user if they join from
   *    multiple devices.
   */
  // One per membership, so one user may count several times
  const participantCount$ = scope.behavior(
    rtcParticipation.slot.members$.pipe(map((members) => members.length)),
  );

  const keyRotationSuppressed$ = rtcParticipation.keyRotationSuppressed$;

  const leaveSoundEffect$ = userMedia$.pipe(
    pairwise(),
    filter(
      ([prev, current]) =>
        current.length <= MAX_PARTICIPANT_COUNT_FOR_SOUND &&
        current.length < prev.length,
    ),
    map(() => {}),
    throttleTime(THROTTLE_SOUND_EFFECT_MS),
    // Avoid doubling up on any auto-leave sounds (e.g. the decline sound),
    // which are handled elsewhere
    takeUntil(autoLeave$),
  );

  const userHangup$ = new Subject<void>();

  const hostHangup$ = hostBridge.hangUp$.pipe(
    tap((request) => {
      request.reply();
    }),
  );

  const leave$: Observable<"user" | "timeout" | "decline" | "allOthersLeft"> =
    merge(
      autoLeave$,
      merge(userHangup$, hostHangup$).pipe(map(() => "user" as const)),
    ).pipe(scope.share);

  const spotlightSpeaker$ = scope.behavior<UserMediaViewModel | undefined>(
    userMedia$.pipe(
      switchMap((mediaItems) =>
        mediaItems.length === 0
          ? of([])
          : combineLatest(
              mediaItems.map((media) =>
                media.speaking$.pipe(map((speaking) => ({ media, speaking }))),
              ),
            ),
      ),
      scan<
        { media: UserMediaViewModel; speaking: boolean }[],
        UserMediaViewModel | undefined,
        undefined
      >(chooseSpotlightSpeaker, undefined),
    ),
  );

  const grid$ = scope.behavior<UserMediaViewModel[]>(
    userMedia$.pipe(
      switchMap((mediaItems) => {
        const bins = mediaItems.map((m) =>
          m.bin$.pipe(map((bin) => [m, bin] as const)),
        );
        // Sort the media by bin order and generate a tile for each one
        return bins.length === 0
          ? of([])
          : combineLatest(bins, (...bins) =>
              bins.sort(([, bin1], [, bin2]) => bin1 - bin2).map(([m]) => m),
            );
      }),
      distinctUntilChanged(arrayShallowEquals),
    ),
  );

  /**
   * Local user media suitable for displaying in a PiP (undefined if not found,
   * video is muted, or if user prefers to not see themselves).
   */
  const localUserMediaForPip$ = scope.behavior<
    LocalUserMediaViewModel | undefined
  >(
    userMedia$.pipe(
      switchMap((userMedia) => {
        const localUserMedia = userMedia.find(
          (m): m is WrappedUserMediaViewModel & LocalUserMediaViewModel =>
            m.type === "user" && m.local,
        );
        if (!localUserMedia) return of(undefined);
        return combineLatest(
          [localUserMedia.videoEnabled$, localUserMedia.alwaysShow$],
          (videoEnabled, alwaysShow) =>
            videoEnabled && alwaysShow ? localUserMedia : undefined,
        );
      }),
    ),
  );

  const spotlightAndPip$ = scope.behavior(
    combineLatest(
      [ringingMedia$, screenShares$, spotlightSpeaker$, localUserMediaForPip$],
      (ringing, screenShares, speaker, localPip) =>
        computeSpotlight({ ringing, screenShares, speaker, localPip }),
    ).pipe(
      distinctUntilChanged(
        (a, b) =>
          arrayShallowEquals(a.spotlight, b.spotlight) && a.pip === b.pip,
      ),
    ),
  );

  const spotlight$ = scope.behavior<MediaViewModel[]>(
    spotlightAndPip$.pipe(
      map(({ spotlight }) => spotlight),
      distinctUntilChanged<MediaViewModel[]>(arrayShallowEquals),
    ),
  );

  const hasRemoteScreenShares$ = scope.behavior<boolean>(
    spotlight$.pipe(
      map((spotlight) =>
        spotlight.some((vm) => vm.type === "screen share" && !vm.local),
      ),
    ),
  );

  const pipEnabled$ = scope.behavior(setPipEnabled$, false);

  // A guess at what the window's mode should be based on the size and shape of
  // the space we have to draw in.
  const naturalWindowMode$ = scope.behavior<WindowMode>(
    viewSize$.pipe(
      map(({ width, height }) => {
        if (height <= 400 && width <= 340) return "pip";
        // Our layouts for flat windows are better at adapting to a small width
        // than our layouts for narrow windows are at adapting to a small height,
        // so we give "flat" precedence here
        if (height <= 600) return "flat";
        if (width <= 600) return "narrow";
        return "normal";
      }),
    ),
  );

  /**
   * The general shape of the window.
   */
  const windowMode$ = scope.behavior<WindowMode>(
    pipEnabled$.pipe(
      switchMap((pip) => (pip ? of<WindowMode>("pip") : naturalWindowMode$)),
    ),
  );

  const spotlightExpandedToggle$ = new Subject<void>();
  const spotlightExpanded$ = createToggle$(
    scope,
    false,
    spotlightExpandedToggle$,
  );

  const layoutSwitchVm = createLayoutSwitchViewModel(
    scope,
    windowMode$,
    hasRemoteScreenShares$,
  );

  const oneOnOneLayoutMedia$: Behavior<OneOnOneMedia | undefined> =
    scope.behavior(
      combineLatest([userMedia$, screenShares$]).pipe(
        switchMap(([userMedia, screenShares]) => {
          // One-on-one layout only supports 2 user media, no screen shares
          if (userMedia.length <= 2 && screenShares.length === 0) {
            const local = userMedia.find(
              (vm): vm is WrappedUserMediaViewModel & LocalUserMediaViewModel =>
                vm.type === "user" && vm.local,
            );

            if (local !== undefined) {
              const remote = userMedia.find(
                (
                  vm,
                ): vm is WrappedUserMediaViewModel & RemoteUserMediaViewModel =>
                  vm.type === "user" && !vm.local,
              );

              if (remote !== undefined) return of({ local, remote });

              // If there's no other user media in the call (could still happen in
              // this branch due to the duplicate tiles option), we could possibly
              // show ringing media instead
              if (userMedia.length === 1)
                return ringingMedia$.pipe(
                  map(
                    (ringingMedia) =>
                      ringingMedia && { local, remote: ringingMedia },
                  ),
                );
            }
          }

          return of(undefined);
        }),
      ),
    );

  const localVideoEnabled$ = scope.behavior<boolean>(
    oneOnOneLayoutMedia$.pipe(
      switchMap((media) =>
        media === undefined ? of(false) : media.local.videoEnabled$,
      ),
    ),
  );

  spotlight$
    .pipe(
      switchMap((media) => {
        let layout;
        const pipMedia = media[0];
        if (pipMedia === undefined) return of(undefined);
        switch (pipMedia.type) {
          case "user":
            layout = pipMedia.videoOrientation$;
            break;
          case "ringing":
            layout = of("landscape" as const);
            break;
          case "screen share":
            layout = of("landscape" as const);
            break;
        }
        return layout;
      }),
      distinctUntilChanged(),
      scope.bind(),
    )
    .subscribe((orientation) => {
      if (orientation === undefined) return;
      logger.info("controls api pip orientation updated:", orientation);
      window.controls.onPipMediaOrientationUpdate?.(orientation);
    });

  /**
   * The media to be used to produce a layout.
   */
  const layoutMedia$ = scope.behavior<LayoutMedia>(
    // We deliberately don't use combineLatest here. Several of the inputs
    // below derive from the same source. So one upstream change cascades
    // through them one at a time. combineLatest would see each step of the
    // cascade and emit layouts built from inputs that never coexisted.
    // Instead, we treat the emissions as a mere "something changed" signal
    // and read every input's current value. The derived behaviors were
    // subscribed before this one and a BehaviorSubject updates its value
    // before notifying. So by the time the first signal arrives every value
    // is already consistent. The duplicate signals from the rest of the
    // cascade are dropped by distinctUntilChanged.
    merge(
      windowMode$,
      layoutSwitchVm.layout$,
      spotlightExpanded$,
      oneOnOneLayoutMedia$,
      localVideoEnabled$,
      spotlightAndPip$,
      grid$,
    ).pipe(
      map(() =>
        computeLayoutMedia({
          windowMode: windowMode$.value,
          layoutMode: layoutSwitchVm.layout$.value,
          spotlightExpanded: spotlightExpanded$.value,
          oneOnOne: oneOnOneLayoutMedia$.value,
          localVideoEnabled: localVideoEnabled$.value,
          ...spotlightAndPip$.value,
          grid: grid$.value,
          desktop: platform === "desktop",
        }),
      ),
      distinctUntilChanged(layoutShallowEquals),
    ),
  );

  const showSpotlightIndicators$ = scope.behavior<boolean>(
    layoutMedia$.pipe(map((l) => l.type !== "grid")),
  );

  const showSpeakingIndicators$ = scope.behavior<boolean>(
    layoutMedia$.pipe(
      map((l) => {
        switch (l.type) {
          case "spotlight-landscape":
          case "spotlight-portrait":
            // If the spotlight is showing the active speaker, we can do without
            // speaking indicators as they're a redundant visual cue. But if
            // screen sharing feeds are in the spotlight we still need them.
            return l.spotlight.some((m) => m.type === "screen share");
          // In expanded spotlight layout, the active speaker is always shown in
          // the picture-in-picture tile so there is no need for speaking
          // indicators. And in one-on-one layout there's no question as to who is
          // speaking.
          case "spotlight-expanded":
          case "one-on-one-desktop":
          case "one-on-one-mobile":
            return false;
          default:
            return true;
        }
      }),
    ),
  );

  const showNameTags$ = scope.behavior<boolean>(
    layoutMedia$.pipe(
      switchMap((l) =>
        l.type === "pip" || l.type === "one-on-one-mobile"
          ? combineLatest([
              humanRoomMembers$,
              members$,
              functionalMembers$,
            ]).pipe(
              map(
                ([humanMembers, callMembers, functional]) =>
                  // Hide name tags by default in these layouts. For safety we
                  // still need to show them in case it wouldn't be clear who
                  // the spotlight media belongs to: a third person in the room,
                  // or a functional member in the call.
                  // TODO: Only hide name tags in DMs, not group chats that just
                  // happen to have only 2 users
                  humanMembers.length > 2 ||
                  callMembers.some((m) => functional.has(m.userId)),
              ),
            )
          : of(true),
      ),
    ),
  );

  const toggleSpotlightExpanded$ = scope.behavior<(() => void) | undefined>(
    windowMode$.pipe(
      switchMap((mode) =>
        mode === "normal"
          ? layoutMedia$.pipe(
              map(
                (l) =>
                  l.type === "spotlight-landscape" ||
                  l.type === "spotlight-expanded",
              ),
            )
          : of(false),
      ),
      distinctUntilChanged(),
      map((enabled) =>
        enabled ? (): void => spotlightExpandedToggle$.next() : undefined,
      ),
    ),
  );

  const edgeToEdge$ = scope.behavior<boolean>(
    layoutMedia$.pipe(map(({ edgeToEdge }) => edgeToEdge)),
  );

  // Only show the layout switch in cases where it has an effect on the layout
  const showLayoutSwitch$ = windowMode$.pipe(
    switchMap((windowMode) => {
      switch (windowMode) {
        case "normal":
          return of(true);
        case "flat":
          return oneOnOneLayoutMedia$.pipe(
            map((oneOnOne) => oneOnOne === undefined),
          );
        default:
          return of(false);
      }
    }),
  );

  const screenTap$ = new Subject<void>();
  const controlsTap$ = new Subject<void>();
  const screenHover$ = new Subject<void>();
  const screenUnhover$ = new Subject<void>();

  const naturallyShowFooter$ = scope.behavior<boolean>(
    edgeToEdge$.pipe(
      switchMap((edgeToEdge) => {
        if (!edgeToEdge) return of(true);

        // Sadly Firefox has some layering glitches that prevent the footer
        // from appearing properly. They happen less often if we never hide
        // the footer.
        if (isFirefox()) return of(true);

        // Layout is edge-to-edge; show/hide the footer in response to interactions
        return windowMode$.pipe(
          switchMap((mode) => {
            if (mode === "pip" && platform !== "desktop") {
              // No controls are shown in mobile pip as interactions are disabled
              return of(false);
            }
            const showInitially = mode !== "flat";
            const timeout$ = mode === "flat" ? timer(showFooterMs) : NEVER;

            return merge(
              screenTap$.pipe(map(() => "tap screen" as const)),
              controlsTap$.pipe(map(() => "tap controls" as const)),
              screenHover$.pipe(map(() => "hover" as const)),
            ).pipe(
              switchScan((state, interaction) => {
                switch (interaction) {
                  case "tap screen":
                    return state
                      ? // Toggle visibility on tap
                        of(false)
                      : // Hide after a timeout
                        timeout$.pipe(
                          map(() => false),
                          startWith(true),
                        );
                  case "tap controls":
                    // The user is interacting with things, so reset the timeout
                    return timeout$.pipe(
                      map(() => false),
                      startWith(true),
                    );
                  case "hover":
                    // Show on hover and hide after a timeout
                    return race(timeout$, screenUnhover$.pipe(take(1))).pipe(
                      map(() => false),
                      startWith(true),
                    );
                }
              }, showInitially),
              startWith(showInitially),
            );
          }),
        );
      }),
    ),
  );

  const showFooterUrlParams = !(
    header === HeaderStyle.None && showControls === false
  );
  const showFooter$ = scope.behavior(
    naturallyShowFooter$.pipe(
      map((naturallyShowFooter) => naturallyShowFooter && showFooterUrlParams),
    ),
  );

  const showModals$ = scope.behavior(
    windowMode$.pipe(map((mode) => mode !== "pip")),
  );

  const showFeedbackModal$ = new Subject<void>();
  const feedbackModal = createFeedbackModalViewModel({
    scope,
    show$: showFeedbackModal$,
    roomId: matrixRoom.roomId,
  });

  const showRageshakeModal$ = new Subject<void>();
  const rageshakeModalVm = createRageshakeModalViewModel({
    scope,
    show$: merge(
      showRageshakeModal$,
      feedbackModal?.showRageshakeModal$ ?? NEVER,
    ),
    roomId: matrixRoom.roomId,
    client,
  });

  const showAudioControlsModal$ = new Subject<void>();
  const audioControlsModalVm$ = createAudioControlsModalViewModel$({
    scope,
    show$: showAudioControlsModal$,
    controlledAudioDevices,
  });

  const showVideoControlsModal$ = new Subject<void>();
  const videoControlsModalVm = createVideoControlsModalViewModel({
    scope,
    show$: showVideoControlsModal$,
  });

  const showProfileModal$ = new Subject<void>();
  const profileModalVm = createProfileModalViewModel({
    scope,
    show$: showProfileModal$,
    client,
    hostBridge,
  });

  const showPreferencesModal$ = new Subject<void>();
  const preferencesModalVm = createPreferencesModalViewModel({
    scope,
    show$: showPreferencesModal$,
  });

  const showDeveloperToolsModal$ = new Subject<void>();
  const developerToolsVm$ = createDeveloperToolsModalViewModel$({
    scope,
    show$: showDeveloperToolsModal$,
    client,
    inCall: {
      roomId: matrixRoom.roomId,
      mediaConnections$: rtcParticipation.mediaConnections$,
      localConnection$,
      keyRotationSuppressed$: rtcParticipation.keyRotationSuppressed$,
      participantCount$,
    },
  });

  const showHeader$ = scope.behavior<boolean>(
    windowMode$.pipe(
      switchMap((mode) => {
        // In small windows the header would be too obstructive
        if (mode === "pip") return of(false);
        // In edge-to-edge layouts, couple the visibility of the header
        // to that of the footer
        return edgeToEdge$.pipe(
          switchMap((edgeToEdge) => (edgeToEdge ? showFooter$ : of(true))),
        );
      }),
    ),
  );

  /**
   * State of the floating spotlight tile, if present.
   */
  const floatingSpotlightTile = createFloatingTile(scope, {
    inline: "end",
    block: "end",
  });
  /**
   * State of the small picture-in-picture tile, if present, when in landscape.
   */
  const landscapePipTile = createFloatingTile(scope, {
    inline: "end",
    block: "start",
  });
  /**
   * State of the small picture-in-picture tile, if present, when in portrait.
   */
  const portraitPipTile = {
    ...createFloatingTile(scope, { inline: "end", block: "end" }),
    size$: scope.behavior(
      showFooter$.pipe(map((showFooter) => (showFooter ? "lg" : "sm"))),
    ),
  };

  // There is a cyclical dependency here: the layout algorithms want to know
  // which tiles are on screen, but to know which tiles are on screen we have to
  // first render a layout. To deal with this we assume initially that all tiles
  // are visible, and loop the data back into the layouts with a Subject.
  const visibleTiles$ = new Subject<number>();
  const setVisibleTiles = (value: number): void => visibleTiles$.next(value);

  const layoutInternals$ = scope.behavior<LayoutScanState & { layout: Layout }>(
    combineLatest([
      layoutMedia$,
      visibleTiles$.pipe(startWith(Infinity), distinctUntilChanged()),
    ]).pipe(
      scan<
        [LayoutMedia, number],
        LayoutScanState & { layout: Layout },
        LayoutScanState
      >(
        ({ tiles: prevTiles }, [media, visibleTiles]) => {
          let layout: Layout;
          let newTiles: TileStore;
          let pip: GridTileViewModel | undefined;
          switch (media.type) {
            case "grid":
            case "spotlight-landscape":
            case "spotlight-portrait":
              [layout, newTiles] = gridLikeLayout(
                media,
                floatingSpotlightTile,
                visibleTiles,
                setVisibleTiles,
                prevTiles,
              );
              break;
            case "spotlight-expanded":
              [layout, newTiles] = spotlightExpandedLayout(
                media,
                landscapePipTile,
                prevTiles,
              );
              break;
            case "one-on-one-desktop":
              [layout, newTiles] = oneOnOneDesktopLayout(
                media,
                landscapePipTile,
                prevTiles,
              );
              pip = layout.pip.vm;
              break;
            case "one-on-one-mobile":
              [layout, newTiles] = oneOnOneMobileLayout(
                media,
                portraitPipTile,
                prevTiles,
              );
              pip = layout.pip?.vm;
              break;
            case "pip":
              [layout, newTiles] = pipLayout(media, prevTiles);
              break;
          }

          for (const tile of newTiles.gridTiles) {
            tile.setShowOutline(tile === pip);
          }

          return { layout, tiles: newTiles };
        },
        { layout: null, tiles: TileStore.empty() },
      ),
    ),
  );

  /**
   * The layout of tiles in the call interface.
   */
  const layout$ = scope.behavior<Layout>(
    layoutInternals$.pipe(
      map(({ layout }) => layout),
      // Drop redundant layout updates before they would hit React.
      distinctUntilChanged(layoutShallowEquals),
    ),
  );

  /**
   * The current generation of the tile store, exposed for debugging purposes.
   */
  const tileStoreGeneration$ = scope.behavior<number>(
    layoutInternals$.pipe(map(({ tiles }) => tiles.generation)),
  );

  /**
   * Whether audio is currently being output through the earpiece.
   */
  const earpieceMode$ = scope.behavior<boolean>(
    combineLatest(
      [mediaDevices.audioOutput.available$, mediaDevices.audioOutput.selected$],
      (available, selected) =>
        selected !== undefined &&
        available.get(selected.id)?.type === "earpiece",
    ),
  );

  /**
   * Callback to toggle between the earpiece and the loudspeaker.
   *
   * This will be `undefined` in case the target does not exist in the list
   * of available audio outputs.
   */
  const audioOutputSwitcher$ = scope.behavior<
    | {
        targetOutput: "earpiece" | "speaker";
        switch: () => void;
      }
    | undefined
  >(
    combineLatest(
      [mediaDevices.audioOutput.available$, mediaDevices.audioOutput.selected$],
      (available, selected) => {
        const selectionType = selected && available.get(selected.id)?.type;

        // If we are in any output mode other than speaker switch to speaker.
        const newSelectionType: "earpiece" | "speaker" =
          selectionType === "speaker" ? "earpiece" : "speaker";
        const newSelection = [...available].find(
          ([, d]) => d.type === newSelectionType,
        );
        if (newSelection === undefined) return undefined;

        const [id] = newSelection;
        return {
          targetOutput: newSelectionType,
          switch: (): void => mediaDevices.audioOutput.select(id),
        };
      },
    ),
  );

  /**
   * Emits an array of reactions that should be visible on the screen.
   */
  // DISCUSSION move this into a reaction file
  // const {visibleReactions$, audibleReactions$} = reactionsObservables$(showReactionSetting$, )
  const visibleReactions$ = scope.behavior(
    showReactions.value$.pipe(
      switchMap((show) => (show ? reactions$ : of({}))),
      scan<
        Record<string, ReactionOption>,
        { sender: string; emoji: string; startX: number }[]
      >((acc, latest) => {
        const newSet: { sender: string; emoji: string; startX: number }[] = [];
        for (const [sender, reaction] of Object.entries(latest)) {
          const startX =
            acc.find((v) => v.sender === sender && v.emoji)?.startX ??
            Math.ceil(Math.random() * 80) + 10;
          newSet.push({ sender, emoji: reaction.emoji, startX });
        }
        return newSet;
      }, []),
    ),
  );

  /**
   * Emits an array of reactions that should be played.
   */
  const audibleReactions$ = playReactionsSound.value$.pipe(
    switchMap((show) =>
      show ? reactions$ : of<Record<string, ReactionOption>>({}),
    ),
    map((reactions) => Object.values(reactions).map((v) => v.name)),
    scan<string[], { playing: string[]; newSounds: string[] }>(
      (acc, latest) => {
        return {
          playing: latest.filter(
            (v) => acc.playing.includes(v) || acc.newSounds.includes(v),
          ),
          newSounds: latest.filter(
            (v) => !acc.playing.includes(v) && !acc.newSounds.includes(v),
          ),
        };
      },
      { playing: [], newSounds: [] },
    ),
    map((v) => v.newSounds),
  );

  const newHandRaised$ = handsRaised$.pipe(
    map((v) => Object.keys(v).length),
    scan(
      (acc, newValue) => ({
        value: newValue,
        playSounds: newValue > acc.value,
      }),
      { value: 0, playSounds: false },
    ),
    filter((v) => v.playSounds),
  );

  const newScreenShare$ = screenShares$.pipe(
    map((v) => v.length),
    scan(
      (acc, newValue) => ({
        value: newValue,
        playSounds: newValue > acc.value,
      }),
      { value: 0, playSounds: false },
    ),
    filter((v) => v.playSounds),
  );

  /**
   * Whether we are sharing our screen: one of our tracks is a screen share.
   */
  const sharingScreen$ = scope.behavior(
    screenShare$.pipe(map((track) => track !== undefined)),
  );

  const screenSharingUnavailable$ = scope.behavior(
    combineLatest(
      [lowBandwidth$, localConnection$.pipe(map(mediaInterrupted))],
      (lowBandwidth, localMediaInterrupted) => {
        if (lowBandwidth) return { reason: "low_bandwidth_mode" as const };
        if (localMediaInterrupted)
          return { reason: "service_interruption" as const };
        return undefined;
      },
    ),
  );

  const screenShareError$ = new BehaviorSubject<Error | undefined>(undefined);
  // Stopped when the mode comes on, and not restarted when it goes: a new
  // share needs the user to pick a screen again
  lowBandwidth$
    .pipe(
      filter((enabled) => enabled && sharingScreen$.value),
      scope.bind(),
    )
    .subscribe(() => {
      rtcParticipation.unpublish("screenShare").catch((e: unknown) => {
        logger.error("Failed to stop the screen share", e);
      });
    });

  /**
   * Callback to toggle screen sharing. If undefined, screen sharing is not possible:
   * the platform cannot capture a screen, or the host hides the button.
   */
  const toggleScreenSharing =
    hideScreensharing || !("getDisplayMedia" in (navigator.mediaDevices ?? {}))
      ? undefined
      : (): void => {
          const track = screenShare$.value;
          if (track === undefined && lowBandwidth$.value) return;
          (track === undefined
            ? rtcParticipation.publish({
                source: "screenShare",
                capture: capture.screenShare,
              })
            : rtcParticipation.unpublish("screenShare")
          ).catch((e: unknown) => {
            logger.error(
              `Screen share ${track === undefined ? "start" : "stop"} failed`,
              e,
            );
            // The user closing the picker is not an error worth showing
            if (isPermissionDenied(e)) return;
            screenShareError$.next(
              e instanceof Error ? e : new Error(String(e)),
            );
          });
        };

  // Tell the host and the analytics about the user's joins and leaves. The
  // participation is joined by the time the view model is built on it
  PosthogAnalytics.instance.eventCallEnded.cacheStartCall(new Date());
  PosthogAnalytics.instance.eventCallStarted.track(matrixRoom.roomId);
  hostBridge.notifyJoined().catch((e) => {
    logger.error("Failed to notify the host that we joined", e);
  });
  const leave = (): void => {
    rtcParticipation.leave();
    hostBridge.notifyHungUp().catch((e) => {
      logger.error("Failed to notify the host that we hung up", e);
    });
  };

  // One reconnect is counted from the first link that dropped until all are
  // back, however many drop in between
  let reconnectStart:
    | { time: number; reason: CallReconnectingReason }
    | undefined = undefined;
  combineLatest([reconnectingReason$, rtcParticipation.state$])
    .pipe(scope.bind())
    .subscribe(([reason, state]) => {
      if (reason !== null) {
        reconnectStart ??= { time: Date.now(), reason };
      } else if (state.kind === "connected" && reconnectStart !== undefined) {
        PosthogAnalytics.instance.eventCallReconnecting.track(
          matrixRoom.roomId,
          reconnectStart.reason,
          (Date.now() - reconnectStart.time) / 1000,
        );
        PosthogAnalytics.instance.eventCallEnded.cacheReconnecting(
          reconnectStart.reason,
        );
        reconnectStart = undefined;
      }
    });

  const showLowBandwidthIndicator$ = scope.behavior(
    layout$.pipe(
      map((layout) => layout.type !== "pip" || platform === "desktop"),
    ),
  );
  const lowBandwidthIndicator$ = scope.behavior(
    showLowBandwidthIndicator$.pipe(
      mapScoped((show, scope) =>
        show
          ? createLowBandwidthIndicatorViewModel({
              scope,
              lowBandwidth$,
              setLowBandwidth,
            })
          : undefined,
      ),
    ),
  );

  const showPoorConnectionHint$ = scope.behavior(
    combineLatest(
      [layout$, edgeToEdge$],
      (layout, edgeToEdge) =>
        showControls &&
        layout.type !== "pip" &&
        !(layout.type === "spotlight-expanded" && edgeToEdge),
    ),
  );
  const poorConnectionHint$ = scope.behavior(
    showPoorConnectionHint$.pipe(
      mapScoped((show, scope) =>
        show
          ? createPoorConnectionHintViewModel({
              scope,
              allConnectionsQuality$: rtcParticipation.allConnectionsQuality$,
              lowBandwidth$,
              setLowBandwidth,
              groupCall$,
            })
          : undefined,
      ),
    ),
  );

  const serviceInterruptions = createServiceInterruptionsViewModel({
    scope,
    roomId: matrixRoom.roomId,
    participationState$: rtcParticipation.state$,
    localConnection$,
    remoteMembers$: rtcParticipation.remoteMembers$,
  });

  const announcements$ = merge(
    lowBandwidthIndicator$.pipe(
      switchMap(
        (lowBandwidthIndicator) =>
          lowBandwidthIndicator?.announcements$ ?? NEVER,
      ),
    ),
    poorConnectionHint$.pipe(
      switchMap(
        (poorConnectionHint) => poorConnectionHint?.announcements$ ?? NEVER,
      ),
    ),
    serviceInterruptions.announcements$,
  );

  return {
    autoLeave$: autoLeave$,
    ringingVm$: ringingMedia$,
    ringingStatusLocation: header === HeaderStyle.AppBar ? "app_bar" : "tile",
    leave$: leave$,
    hangup: (): void => userHangup$.next(),
    leave,
    toggleScreenSharing: toggleScreenSharing,
    sharingScreen$: sharingScreen$,
    screenSharingUnavailable$,
    screenShareError$,
    dismissScreenShareError: (): void => screenShareError$.next(undefined),
    camera$,

    tapScreen: (): void => screenTap$.next(),
    tapControls: (): void => controlsTap$.next(),
    hoverScreen: (): void => screenHover$.next(),
    unhoverScreen: (): void => screenUnhover$.next(),

    fatalError$: scope.behavior(
      rtcParticipation.state$.pipe(
        map((state) =>
          state.kind === "failed" ? fromMatrixRTCError(state.error) : null,
        ),
      ),
    ),
    participantCount$: participantCount$,
    keyRotationSuppressed$: keyRotationSuppressed$,
    lowBandwidth$,
    setLowBandwidth,
    localMember$: rtcParticipation.localMember$,
    remoteMembers$: rtcParticipation.remoteMembers$,
    handsRaised$: handsRaised$,
    reactions$: reactions$,
    reactionsUnavailable$,
    joinSoundEffect$: joinSoundEffect$,
    leaveSoundEffect$: leaveSoundEffect$,
    newHandRaised$: newHandRaised$,
    newScreenShare$: newScreenShare$,
    audibleReactions$: audibleReactions$,
    visibleReactions$: visibleReactions$,

    spotlightExpanded$: spotlightExpanded$,
    toggleSpotlightExpanded$: toggleSpotlightExpanded$,
    layoutSwitchVm$: scope.behavior(
      showLayoutSwitch$.pipe(
        map((show) => (show ? layoutSwitchVm : undefined)),
      ),
    ),
    layout$: layout$,
    tileStoreGeneration$: tileStoreGeneration$,
    showSpotlightIndicators$: showSpotlightIndicators$,
    showSpeakingIndicators$: showSpeakingIndicators$,
    showNameTags$,
    showHeader$: showHeader$,
    showFooter$: showFooter$,
    showModals$,
    feedbackModal: feedbackModal && {
      show: () => showFeedbackModal$.next(),
      vm: feedbackModal.vm,
    },
    rageshakeModal: {
      show: () => showRageshakeModal$.next(),
      vm: rageshakeModalVm,
    },
    audioControlsModal: {
      show: () => showAudioControlsModal$.next(),
      vm$: audioControlsModalVm$,
    },
    videoControlsModal: {
      show: () => showVideoControlsModal$.next(),
      vm: videoControlsModalVm,
    },
    profileModal: profileModalVm && {
      show: () => showProfileModal$.next(),
      vm: profileModalVm,
    },
    preferencesModal: {
      show: () => showPreferencesModal$.next(),
      vm: preferencesModalVm,
    },
    developerToolsModal$: scope.behavior(
      developerToolsVm$.pipe(
        map((vm) => vm && { show: () => showDeveloperToolsModal$.next(), vm }),
      ),
    ),
    edgeToEdge$,
    earpieceMode$: earpieceMode$,
    audioOutputSwitcher$: audioOutputSwitcher$,
    announcements$,
    lowBandwidthIndicatorVm$: scope.behavior(
      lowBandwidthIndicator$.pipe(
        switchMap(
          (lowBandwidthIndicator) =>
            lowBandwidthIndicator?.vm$ ?? of(undefined),
        ),
      ),
    ),
    poorConnectionHintVm$: scope.behavior(
      poorConnectionHint$.pipe(
        switchMap(
          (poorConnectionHint) => poorConnectionHint?.vm$ ?? of(undefined),
        ),
      ),
    ),
    serviceInterruptionsVm$: serviceInterruptions.vm$,
  };
}

/** Whether an error, or the browser error the SDK wrapped, is the user saying no. */
function isPermissionDenied(e: unknown): boolean {
  const cause = e instanceof Error && e.cause !== undefined ? e.cause : e;
  return cause instanceof DOMException && cause.name === "NotAllowedError";
}

/** The members a call can be with: those in the room and those invited. */
function roomMembers(
  room: Pick<MatrixRoom, "getMembersWithMembership">,
): RoomMember[] {
  return room
    .getMembersWithMembership(KnownMembership.Join)
    .concat(room.getMembersWithMembership(KnownMembership.Invite));
}
