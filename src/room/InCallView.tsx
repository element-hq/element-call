/*
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type EncryptionSystem,
  type LocalMedia,
  MatrixRTCMode,
} from "@element-hq/matrixrtc-sdk";
import {
  type RTCParticipationOptions,
  type RTCSlot,
  constant,
} from "@element-hq/matrixrtc-sdk";
import {
  ChatProblemIcon,
  CodeIcon,
  EditIcon,
  MicOnIcon,
  PreferencesIcon,
  VideoCallIcon,
  VideoCallOffIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";
import { Menu, MenuItem, ToggleMenuItem } from "@vector-im/compound-web";
import classNames from "classnames";
import { type MatrixClient, type Room as MatrixRoom } from "matrix-js-sdk";
import { logger as rootLogger } from "matrix-js-sdk/lib/logger";
import {
  type FC,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { filter, type Observable, skip, switchMap } from "rxjs";

import {
  useAppBarHidden,
  useAppBarSecondaryButton,
  useAppBarSubtitle,
} from "../AppBar.tsx";
import { AudioControlsModal } from "../AudioControlsModal.tsx";
import { SettingsIconButton } from "../button/Button.tsx";
import { InviteButton } from "../button/InviteButton";
import { CallFooter, type FooterSnapshot } from "../components/CallFooter.tsx";
import { createCallFooterViewModel } from "../components/CallFooterViewModel.tsx";
import {
  LowBandwidthIndicator,
  type LowBandwidthIndicatorSnapshot,
} from "../components/LowBandwidthIndicator.tsx";
import { createLowBandwidthIndicatorViewModel } from "../components/LowBandwidthIndicatorViewModel.ts";
import {
  PoorConnectionHint,
  type PoorConnectionHintSnapshot,
} from "../components/PoorConnectionHint.tsx";
import { createPoorConnectionHintViewModel } from "../components/PoorConnectionHintViewModel.ts";
import { Config } from "../config/Config";
import { DeveloperToolsModal } from "../DeveloperToolsModal.tsx";
import { E2eeType } from "../e2ee/e2eeType";
import { FeedbackModal } from "../FeedbackModal.tsx";
import { type CallLayoutOutputs } from "../grid/CallLayout";
import { Grid, type TileProps } from "../grid/Grid";
import { makeGridLayout } from "../grid/GridLayout";
import { makeOneOnOneDesktopLayout } from "../grid/OneOnOneDesktopLayout";
import { makeOneOnOneMobileLayout } from "../grid/OneOnOneMobileLayout";
import { makeSpotlightExpandedLayout } from "../grid/SpotlightExpandedLayout";
import { makeSpotlightLandscapeLayout } from "../grid/SpotlightLandscapeLayout";
import { makeSpotlightPortraitLayout } from "../grid/SpotlightPortraitLayout";
import { Header, LeftNav, RightNav, RoomHeaderInfo } from "../Header";
import { useHostBridge } from "../HostBridge.ts";
import { useHostWindow } from "../HostWindowContext";
import { useMediaDevices } from "../MediaDevicesContext.ts";
import overlayStyles from "../Overlay.module.css";
import { platform } from "../Platform";
import { PreferencesModal } from "../PreferencesModal.tsx";
import { ProfileModal } from "../ProfileModal.tsx";
import { useRageshakeRequestModal } from "../rageshake/submit.ts";
import { RageshakeModal } from "../RageshakeModal.tsx";
import { ReactionsReader } from "../reactions/ReactionsReader";
import {
  ReactionsSenderProvider,
  useReactionsSender,
} from "../reactions/useReactionsSender";
import { useRootElement } from "../RootElementContext";
import {
  advancedCamera,
  advancedScreenShare,
  autoGainControlSetting,
  cameraBitrate,
  cameraCodec,
  cameraFramerate,
  cameraResolution,
  customTransport,
  echoCancellationSetting,
  matrixRTCMode as matrixRTCModeSetting,
  noiseSuppressionSetting,
  parseResolution,
  screenShareBitrate,
  screenShareCodec,
  screenShareFramerate,
  screenShareResolution,
  poorConnectionHint,
} from "../settings";
import {
  type CallNotificationWrapper,
  createSentCallNotification$,
} from "../state/CallViewModel/CallNotificationLifecycle.ts";
import {
  type CallViewModel,
  callViewModelOptionsFromParams,
  type CaptureSettings,
  createCallViewModel$,
  initialPublishRequests,
} from "../state/CallViewModel/CallViewModel.ts";
import { type Layout } from "../state/layout-types.ts";
import { muteAllAudio$ } from "../state/MuteAllAudioModel.ts";
import { type MuteStates } from "../state/MuteStates";
import { ObservableScope } from "../state/ObservableScope.ts";
import { GridTileViewModel, type TileViewModel } from "../state/TileViewModel";
import { type ViewModel } from "../state/ViewModel.ts";
import { GridTile } from "../tile/GridTile";
import { RingingStatus } from "../tile/RingingStatus.tsx";
import { SpotlightTile } from "../tile/SpotlightTile";
import { Toast } from "../Toast.tsx";
import { useBackgroundEffectsState$ } from "../tracks/BackgroundEffectsContext";
import { MemberAudioRenderer } from "../tracks/MemberAudioRenderer.tsx";
import { HeaderStyle, useUrlParams } from "../UrlParams";
import { useAnnouncement } from "../useAnnouncement";
import { useBehavior } from "../useBehavior.ts";
import { useCallViewKeyboardShortcuts } from "../useCallViewKeyboardShortcuts";
import { useMeasure } from "../useMeasure";
import { useMergedRefs } from "../useMergedRefs";
import { useValueBehavior } from "../useValueBehavior.ts";
import { useWakeLock } from "../useWakeLock";
import { observeElementSize$ } from "../utils/elementSize";
import { VideoControlsModal } from "../VideoControlsModal.tsx";
import { CallEventAudioRenderer } from "./CallEventAudioRenderer";
import { EarpieceOverlay } from "./EarpieceOverlay.tsx";
import styles from "./InCallView.module.css";
import { RageshakeRequestModal } from "./RageshakeRequestModal";
import { ReactionsAudioRenderer } from "./ReactionAudioRenderer";
import { ReactionsOverlay } from "./ReactionsOverlay";
import { RingingAudioRenderer } from "./RingingAudioRenderer.tsx";
import { type MatrixInfo } from "./VideoPreview";

declare module "react" {
  interface CSSProperties {
    "--call-view-safe-area-inset-top"?: string;
    "--call-view-safe-area-inset-bottom"?: string;
  }
}

export interface ActiveCallProps extends Omit<
  InCallViewProps,
  | "vm"
  | "footerVm"
  | "developerSettingsVm"
  | "lowBandwidthIndicatorVm"
  | "poorConnectionHintVm"
> {
  client: Pick<
    MatrixClient,
    // Our own identity: call view model, footer, settings
    | "getUserId"
    | "getDeviceId"
    // Developer settings: the local transport and authenticating with it,
    // `getOpenIdToken` for the JWT service flow, `getLivekitToken` for the
    // client-server API flow (MSC4195)
    | "getDomain"
    | "getOpenIdToken"
    | "getLivekitToken"
    // Reactions and raised hands: sending, lowering, and decrypting
    | "sendEvent"
    | "redactEvent"
    | "decryptEventIfNeeded"
    // `on`/`off`, to listen for `MatrixEventEvent.Decrypted` (reactions once
    // decrypted)
    | "on"
    | "off"
    // Profile: display name and avatar, for the settings and the call ended view
    | "getUser"
    | "setDisplayName"
    | "setAvatarUrl"
    | "uploadContent"
    // Developer settings
    | "doesServerSupportUnstableFeature"
    | "getCrypto"
    // Rageshakes
    | "isKeyBackupKeyStored"
  > & { secretStorage: Pick<MatrixClient["secretStorage"], "hasKey"> };
  matrixRoom: Pick<
    MatrixRoom,
    // Call view model and reactions
    | "roomId"
    // Joined and invited members, for the call view model
    | "getMembersWithMembership"
    // Call notifications, for the call view model
    | "_unstable_getStickyEvents"
    // Functional members, for the call view model
    | "getLiveTimeline"
    // Raised hands already in the room, for the reactions reader
    | "relations"
    // `on`/`off`, to listen for:
    // - `RoomStateEvent.Members` (call view model members)
    // - `RoomStateEvent.Events` (call view model functional members)
    // - `RoomEvent.Timeline` and `RoomStickyEventsEvent.Update` (call notifications)
    // - `RoomEvent.Timeline`, `RoomEvent.Redaction` and
    //   `RoomEvent.LocalEchoUpdated` (reactions and raised hands)
    | "on"
    | "off"
  >;
  /** The slot to join; the call leaves it again when it ends. */
  slot: RTCSlot;
  /** The call notifications sent with our join, so the call can show it ringing. */
  sentCallNotification$: Observable<CallNotificationWrapper>;
  e2eeSystem: EncryptionSystem;
  /** The tracks the lobby opened, for the join to publish. */
  media: LocalMedia;
  /** Whether the homeserver supports sticky events (MSC4354), which Matrix 2.0 needs. */
  stickyEventsSupported: boolean;
  // TODO refactor those reasons into an enum
  onLeft: (
    reason: "user" | "timeout" | "decline" | "allOthersLeft" | "error",
  ) => void;
}

export const ActiveCall: FC<ActiveCallProps> = (props) => {
  const [vm, setVm] = useState<CallViewModel | null>(null);
  const [footerVm, setFooterVm] = useState<ViewModel<FooterSnapshot> | null>(
    null,
  );
  const [lowBandwidthIndicatorVm, setLowBandwidthIndicatorVm] =
    useState<ViewModel<LowBandwidthIndicatorSnapshot> | null>(null);
  const [poorConnectionHintVm, setPoorConnectionHintVm] =
    useState<ViewModel<PoorConnectionHintSnapshot> | null>(null);

  const urlParams = useUrlParams();
  const hostBridge = useHostBridge();
  const mediaDevices = useMediaDevices();
  const backgroundEffectsState$ = useBackgroundEffectsState$();
  // The element we have to draw the call in: the page, or the container a host
  // gave us. Its size, not the window's, decides how the call is laid out.
  const rootElement = useRootElement();
  // A behavior, not a dependency of the effect below: the call must outlive a
  // move of its element to another window.
  const hostWindow$ = useValueBehavior(useHostWindow());
  useEffect(() => {
    rootLogger.info("START CALL VIEW SCOPE");
    const scope = new ObservableScope();
    const reactionsReader = new ReactionsReader(
      scope,
      props.slot.members$,
      props.matrixRoom,
      props.client,
    );
    const { autoLeaveWhenOthersLeft, waitForCallPickup, sendNotificationType } =
      urlParams;

    const capture = captureSettings();
    const rtcParticipation = props.slot.join({
      ...rtcParticipationOptions(urlParams, props.stickyEventsSupported),
      // Without a lobby nothing was captured and the join captures itself
      publish:
        props.media.requests.length > 0
          ? props.media
          : initialPublishRequests(
              props.muteStates,
              mediaDevices,
              capture,
              backgroundEffectsState$.value,
            ),
    });

    const vm = createCallViewModel$(
      scope,
      {
        rtcParticipation,
        matrixRoom: props.matrixRoom,
        client: props.client,
        mediaDevices,
        muteStates: props.muteStates,
        encryptionSystem: props.e2eeSystem,
        viewSize$: scope.behavior(
          hostWindow$.pipe(
            switchMap((hostWindow) =>
              observeElementSize$(rootElement, hostWindow),
            ),
          ),
        ),
        handsRaisedSubject$: reactionsReader.raisedHands$,
        reactionsSubject$: reactionsReader.reactions$,
      },
      {
        ...callViewModelOptionsFromParams(urlParams),
        capture,
        backgroundEffectsState$,
        hostBridge,
        autoLeaveWhenOthersLeft,
        waitForCallPickup: waitForCallPickup && sendNotificationType === "ring",
        sentCallNotification$: createSentCallNotification$(
          scope,
          props.sentCallNotification$,
        ),
      },
    );
    setVm(vm);

    vm.leave$.pipe(scope.bind()).subscribe(props.onLeft);

    return (): void => {
      // The slot outlives the call, and joins again only once this has left
      rtcParticipation.leave();
      scope.end();
    };
  }, [
    props.slot,
    props.sentCallNotification$,
    props.matrixRoom,
    props.muteStates,
    props.e2eeSystem,
    props.onLeft,
    urlParams,
    hostBridge,
    mediaDevices,
    backgroundEffectsState$,
    props.client,
    props.media,
    props.stickyEventsSupported,
    rootElement,
    hostWindow$,
  ]);

  useEffect(() => {
    if (vm === null) return;

    const scope = new ObservableScope();
    const footerVm = createCallFooterViewModel(
      scope,
      vm,
      props.muteStates,
      mediaDevices,
      backgroundEffectsState$,
      `${props.client.getUserId()}:${props.client.getDeviceId()}`,
      { showControls: urlParams.showControls, header: urlParams.header },
    );
    setFooterVm(footerVm);
    setLowBandwidthIndicatorVm(
      createLowBandwidthIndicatorViewModel(scope, vm, {
        showControls: urlParams.showControls,
        platform,
      }),
    );
    setPoorConnectionHintVm(
      createPoorConnectionHintViewModel(scope, vm, poorConnectionHint.value$, {
        showControls: urlParams.showControls,
      }),
    );

    return (): void => {
      scope.end();
    };
  }, [
    props.matrixRoom,
    props.muteStates,
    props.e2eeSystem,
    props.onLeft,
    urlParams,
    mediaDevices,
    backgroundEffectsState$,
    props.client,
    vm,
  ]);

  if (vm === null) return null;
  if (footerVm === null) return null;
  if (lowBandwidthIndicatorVm === null) return null;
  if (poorConnectionHintVm === null) return null;

  return (
    <ReactionsSenderProvider
      vm={vm}
      room={props.matrixRoom}
      client={props.client}
    >
      <InCallView
        {...props}
        vm={vm}
        footerVm={footerVm}
        lowBandwidthIndicatorVm={lowBandwidthIndicatorVm}
        poorConnectionHintVm={poorConnectionHintVm}
      />
    </ReactionsSenderProvider>
  );
};

export interface InCallViewProps {
  vm: CallViewModel;
  footerVm: ViewModel<FooterSnapshot>;
  lowBandwidthIndicatorVm: ViewModel<LowBandwidthIndicatorSnapshot>;
  poorConnectionHintVm: ViewModel<PoorConnectionHintSnapshot>;
  matrixInfo: MatrixInfo;
  matrixRoom: Pick<MatrixRoom, "roomId">;
  muteStates: MuteStates;
  onShareClick: (() => void) | null;
}

export const InCallView: FC<InCallViewProps> = ({
  vm,
  footerVm,
  lowBandwidthIndicatorVm,
  poorConnectionHintVm,
  matrixInfo,
  matrixRoom,
  muteStates,
  onShareClick,
}) => {
  const logger = rootLogger.getChild("[InCallView]");
  const { t } = useTranslation();
  const { sendReaction, toggleRaisedHand } = useReactionsSender();

  useWakeLock();

  const containerRef1 = useRef<HTMLDivElement | null>(null);
  const [containerRef2, bounds] = useMeasure();
  // Merge the refs so they can attach to the same element
  const containerRef = useMergedRefs(containerRef1, containerRef2);

  // The fixed grid is positioned against Element Call's root, so offsets
  // handed to it have to be measured from there rather than from the
  // viewport. Standalone the two are the same, the root being the page; for a
  // component the root sits wherever the host put it, and measuring from the
  // viewport would push the grid down by that much again. Taken at the same
  // moment as `bounds`, so that the two agree however the host has scrolled.
  const rootElement = useRootElement();
  const rootTop = useMemo(
    () => rootElement.getBoundingClientRect().top,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rootElement, bounds],
  );
  const topWithinRoot = bounds.top - rootTop;

  const { showControls, header: headerStyle } = useUrlParams();

  const muteAllAudio = useBehavior(muteAllAudio$);
  const toggleAudio = useBehavior(muteStates.audio.toggle$);
  const toggleVideo = useBehavior(muteStates.video.toggle$);
  const setAudioEnabled = useBehavior(muteStates.audio.setEnabled$);
  const cameraMenuVm = useBehavior(footerVm.cameraMenuVm$);
  const cameraUnavailable = useBehavior(cameraMenuVm.unavailableReason$);
  const [liveRegion, announce] = useAnnouncement();
  // The shortcut does what the camera button does: says why, and nothing else
  const explainCameraUnavailable = useCallback(
    () => announce(t("low_bandwidth_mode.camera_unavailable")),
    [announce, t],
  );
  useEffect(() => {
    const subscription = vm.lowBandwidth$
      .pipe(skip(1), filter(Boolean))
      .subscribe(() => announce(t("low_bandwidth_mode.turned_on")));
    return (): void => subscription.unsubscribe();
  }, [vm, announce, t]);

  useCallViewKeyboardShortcuts(
    toggleAudio,
    cameraUnavailable === "lowBandwidthMode"
      ? explainCameraUnavailable
      : toggleVideo,
    setAudioEnabled,
    (reaction) => void sendReaction(reaction),
    () => void toggleRaisedHand(),
  );

  const ringingVm = useBehavior(vm.ringingVm$);
  const remoteMembers = useBehavior(vm.remoteMembers$);
  const participantCount = useBehavior(vm.participantCount$);
  const lowBandwidth = useBehavior(vm.lowBandwidth$);
  const reconnecting = useBehavior(vm.reconnecting$);
  const screenShareError = useBehavior(vm.screenShareError$);
  const layout = useBehavior(vm.layout$);
  const edgeToEdge = useBehavior(vm.edgeToEdge$);
  const showNameTags = useBehavior(vm.showNameTags$);
  const showHeader = useBehavior(vm.showHeader$);
  const showModals = useBehavior(vm.showModals$);
  const audioControlsModalVm = useBehavior(vm.audioControlsModal.vm$);
  const developerToolsModal = useBehavior(vm.developerToolsModal$);
  const earpieceMode = useBehavior(vm.earpieceMode$);
  const audioOutputSwitcher = useBehavior(vm.audioOutputSwitcher$);

  const fatalCallError = useBehavior(vm.fatalError$);
  // Stop the rendering and throw for the error boundary
  if (fatalCallError) {
    logger.debug("fatalCallError stop rendering", fatalCallError);
    throw fatalCallError;
  }

  // iOS Safari doesn't reliably fire `click` on plain <div>s, so we listen
  // for `pointerup` instead. Scrolls end in `pointercancel`, not `pointerup`,
  // so this still only fires for taps.
  const onViewPointerUp = useCallback(
    (e: ReactPointerEvent) => {
      if (
        e.pointerType === "touch" &&
        // If an interactive element was tapped, don't count this as a tap on the screen
        (e.target as Element).closest?.("button, input") === null
      )
        vm.tapScreen();
    },
    [vm],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent) => {
      if (e.pointerType === "mouse") vm.hoverScreen();
    },
    [vm],
  );
  const onPointerOut = useCallback(() => vm.unhoverScreen(), [vm]);

  const [headerRef, headerBounds] = useMeasure();
  const [footerRef, footerBounds] = useMeasure();
  const [indicatorRef, indicatorBounds] = useMeasure();
  const cameraButtonRef = useRef<HTMLButtonElement>(null);
  const lowBandwidthFocusRef = useRef<HTMLButtonElement>(null);
  const indicatorShown = useBehavior(lowBandwidthIndicatorVm.shown$);
  const indicatorInline = useBehavior(lowBandwidthIndicatorVm.inline$);
  // An inline indicator takes its row from the tile
  const indicatorHeight =
    indicatorShown && indicatorInline ? indicatorBounds.height : 0;

  const gridBounds = useMemo(
    () => ({
      width: bounds.width,
      height:
        bounds.height -
        (edgeToEdge
          ? 0
          : headerBounds.height + footerBounds.height + indicatorHeight),
    }),
    [
      bounds.width,
      bounds.height,
      headerBounds.height,
      footerBounds.height,
      indicatorHeight,
      edgeToEdge,
    ],
  );
  const gridBounds$ = useValueBehavior(gridBounds);

  useAppBarHidden(!showHeader);
  useAppBarSubtitle(
    ringingVm && vm.ringingStatusLocation === "app_bar" && (
      <RingingStatus vm={ringingVm} />
    ),
  );

  let header: ReactNode = null;
  switch (headerStyle) {
    case HeaderStyle.AppBar: {
      // dont build a header here. The AppBar will take care of it.
      break;
    }
    case HeaderStyle.None:
      // Cosmetic header to fill out space while still affecting the bounds of
      // the grid
      header = showHeader && (
        <div
          className={classNames(styles.header, styles.filler)}
          ref={headerRef}
        />
      );
      break;
    case HeaderStyle.Standard:
      header = (
        <Header
          className={classNames(styles.header, {
            [styles.overlay]: edgeToEdge,
            [styles.hidden]: !showHeader,
          })}
          ref={headerRef}
          disconnectedBanner={false} // This screen has its own 'reconnecting' toast
        >
          <LeftNav>
            <RoomHeaderInfo
              id={matrixInfo.roomId}
              name={matrixInfo.roomName}
              avatarUrl={matrixInfo.roomAvatar}
              encrypted={matrixInfo.e2eeSystem.kind !== E2eeType.NONE}
              participantCount={participantCount}
            />
          </LeftNav>
          <RightNav>
            {showControls && onShareClick !== null && (
              <InviteButton className={styles.invite} onClick={onShareClick} />
            )}
          </RightNav>
        </Header>
      );
  }

  const onDismissScreenShareToast = useCallback(
    () => vm.dismissScreenShareError(),
    [vm],
  );
  const screenShareToast = (
    <Toast
      onDismiss={onDismissScreenShareToast}
      open={screenShareError !== undefined}
      autoDismiss={5000}
      modal={false}
    >
      {t("error.screen_share_failed")}
    </Toast>
  );

  // The reconnecting toast cannot be dismissed
  const onDismissReconnectingToast = useCallback(() => {}, []);
  // We need to use a non-modal toast to avoid trapping focus within the toast.
  // However, a non-modal toast will not render any background overlay on its
  // own, so we must render one manually.
  const reconnectingToast = (
    <>
      <div
        className={classNames(overlayStyles.bg, overlayStyles.animate)}
        data-state={reconnecting ? "open" : "closed"}
      />
      <Toast
        onDismiss={onDismissReconnectingToast}
        open={reconnecting}
        modal={false}
      >
        {t("common.reconnecting")}
      </Toast>
    </>
  );

  const earpieceOverlay = (
    <EarpieceOverlay
      show={earpieceMode && !reconnecting}
      onBackToVideoPressed={audioOutputSwitcher?.switch}
    />
  );

  // If the reconnecting toast or earpiece overlay obscures the media tiles, we
  // need to remove them from the accessibility tree and block focus.
  const contentObscured = reconnecting || earpieceMode;

  const showProfileModal = vm.profileModal?.show;
  const Tile = useMemo(
    () =>
      function Tile({
        ref,
        className,
        style,
        targetWidth,
        targetHeight,
        model,
      }: TileProps<TileViewModel, HTMLDivElement>): ReactNode {
        const spotlightExpanded = useBehavior(vm.spotlightExpanded$);
        const onToggleExpanded = useBehavior(vm.toggleSpotlightExpanded$);
        const showSpotlightIndicators = useBehavior(
          vm.showSpotlightIndicators$,
        );
        const showSpeakingIndicators = useBehavior(vm.showSpeakingIndicators$);
        const showNameTags = useBehavior(vm.showNameTags$);
        const showRingingStatus = vm.ringingStatusLocation === "tile";
        const showOutline = useBehavior(
          model instanceof GridTileViewModel
            ? model.showOutline$
            : constant(false),
        );

        return model instanceof GridTileViewModel ? (
          <GridTile
            ref={ref}
            vm={model}
            onOpenProfile={showProfileModal ?? null}
            targetWidth={targetWidth}
            targetHeight={targetHeight}
            className={classNames(className, styles.tile)}
            style={style}
            showSpeakingIndicators={showSpeakingIndicators}
            showNameTags={showNameTags}
            showRingingStatus={showRingingStatus}
            showOutline={showOutline}
            focusable={!contentObscured}
          />
        ) : (
          <SpotlightTile
            ref={ref}
            vm={model}
            expanded={spotlightExpanded}
            onToggleExpanded={onToggleExpanded}
            targetWidth={targetWidth}
            targetHeight={targetHeight}
            showIndicators={showSpotlightIndicators}
            showNameTags={showNameTags}
            showRingingStatus={showRingingStatus}
            focusable={!contentObscured}
            className={classNames(className, styles.tile)}
            style={style}
          />
        );
      },
    [vm, contentObscured, showProfileModal],
  );

  const layouts = useMemo(() => {
    const inputs = { minBounds$: gridBounds$ };
    return {
      grid: makeGridLayout(inputs),
      "spotlight-landscape": makeSpotlightLandscapeLayout(inputs),
      "spotlight-portrait": makeSpotlightPortraitLayout(inputs),
      "spotlight-expanded": makeSpotlightExpandedLayout(inputs),
      "one-on-one-desktop": makeOneOnOneDesktopLayout(inputs),
      "one-on-one-mobile": makeOneOnOneMobileLayout(inputs),
    };
  }, [gridBounds$]);

  const showFooter = useBehavior(footerVm.showFooter$);
  const renderContent = (): JSX.Element => {
    if (layout.type === "pip") {
      return (
        <SpotlightTile
          className={styles.tile}
          data-maximised
          vm={layout.spotlight}
          expanded
          onToggleExpanded={undefined}
          targetWidth={gridBounds.width}
          targetHeight={gridBounds.height}
          showIndicators={false}
          showNameTags={showNameTags}
          showRingingStatus={vm.ringingStatusLocation === "tile"}
          focusable={!contentObscured}
          aria-hidden={contentObscured}
        />
      );
    }

    const layers = layouts[layout.type] as CallLayoutOutputs<Layout>;
    const fixedGrid = (
      <Grid
        key="fixed"
        className={styles.fixedGrid}
        style={{
          // If not edge-to-edge, consume the header insets right here.
          insetBlockStart: edgeToEdge ? 0 : topWithinRoot + headerBounds.height,
          height: edgeToEdge ? "100%" : gridBounds.height,
          // If edge-to-edge, compute new safe area insets that account for the
          // header and footer, passing them down to the tiles.
          "--call-view-safe-area-inset-top":
            edgeToEdge && headerStyle !== HeaderStyle.None && showHeader
              ? // Header has two relevant cases: if it's an app bar, it lives
                // outside the InCallView and consumes the safe area insets
                // itself. Otherwise account for the safe area and header size
                // as part of the InCallView.
                headerStyle === HeaderStyle.AppBar
                ? `${topWithinRoot}px`
                : `calc(env(safe-area-inset-top) + ${headerBounds.height}px)`
              : undefined,
          "--call-view-safe-area-inset-bottom":
            edgeToEdge && showFooter
              ? // Footer always lives inside the InCallView.
                `calc(env(safe-area-inset-bottom) + ${footerBounds.height}px)`
              : undefined,
        }}
        model={layout}
        Layout={layers.fixed}
        Tile={Tile}
        aria-hidden={contentObscured}
      />
    );
    const scrollingGrid = (
      <Grid
        key="scrolling"
        className={styles.scrollingGrid}
        model={layout}
        Layout={layers.scrolling}
        Tile={Tile}
        aria-hidden={contentObscured}
      />
    );

    // Put the right layer in the foreground for the requested layout
    switch (layers.foreground) {
      case "fixed":
        return (
          <>
            {scrollingGrid}
            {fixedGrid}
          </>
        );
      case "scrolling":
        return (
          <>
            {fixedGrid}
            {scrollingGrid}
          </>
        );
    }
  };

  const rageshakeRequestModalProps = useRageshakeRequestModal(
    matrixRoom.roomId,
  );

  const [settingsOpen, setSettingsOpen] = useState(false);
  useAppBarSecondaryButton(
    <Menu
      title={t("common.settings")}
      open={settingsOpen}
      onOpenChange={setSettingsOpen}
      trigger={
        <SettingsIconButton key="settings" data-testid="settings-app-bar" />
      }
    >
      {vm.feedbackModal && (
        <MenuItem
          Icon={EditIcon}
          label={t("feedback.send")}
          onSelect={vm.feedbackModal.show}
        />
      )}
      <MenuItem
        Icon={ChatProblemIcon}
        label={t("rageshake.title")}
        onSelect={vm.rageshakeModal.show}
      />
      <MenuItem
        Icon={MicOnIcon}
        label={t("common.audio_controls")}
        onSelect={vm.audioControlsModal.show}
      />
      <MenuItem
        Icon={VideoCallIcon}
        label={t("common.video_controls")}
        onSelect={vm.videoControlsModal.show}
      />
      <ToggleMenuItem
        key="low_bandwidth"
        Icon={VideoCallOffIcon}
        label={t("low_bandwidth_mode.switch_label")}
        checked={lowBandwidth}
        onSelect={(e) => {
          e.preventDefault();
          vm.setLowBandwidth(!lowBandwidth);
        }}
      />
      <MenuItem
        Icon={PreferencesIcon}
        label={t("common.preferences")}
        onSelect={vm.preferencesModal.show}
      />
      {developerToolsModal && (
        <MenuItem
          Icon={CodeIcon}
          label={t("developer_mode.title")}
          onSelect={developerToolsModal.show}
        />
      )}
    </Menu>,
  );

  return (
    // The pointer handler here exists to control the visibility of the footer,
    // and the footer is also viewable by moving focus into it, so this is fine.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      className={styles.inRoom}
      ref={containerRef}
      // Which layout the call has settled on, for tests and for anyone
      // wondering why the call looks the way it does at the size it was given
      data-layout={layout.type}
      onPointerUp={onViewPointerUp}
      onPointerMove={onPointerMove}
      onPointerOut={onPointerOut}
    >
      {header}
      <MemberAudioRenderer members={remoteMembers} muted={muteAllAudio} />
      {renderContent()}
      <CallEventAudioRenderer vm={vm} muted={muteAllAudio} />
      <ReactionsAudioRenderer vm={vm} muted={muteAllAudio} />
      <RingingAudioRenderer vm={ringingVm} muted={muteAllAudio} />
      {liveRegion}
      {reconnectingToast}
      {screenShareToast}
      {earpieceOverlay}
      <ReactionsOverlay vm={vm} />
      <LowBandwidthIndicator
        ref={indicatorRef}
        vm={lowBandwidthIndicatorVm}
        footerHeight={showFooter ? footerBounds.height : null}
        focusAfterCancel={cameraButtonRef}
        focusRef={lowBandwidthFocusRef}
      />
      <PoorConnectionHint
        vm={poorConnectionHintVm}
        footerHeight={showFooter ? footerBounds.height : null}
        announce={announce}
        focusAfterTurnOn={lowBandwidthFocusRef}
      />
      <CallFooter
        ref={footerRef}
        cameraButtonRef={cameraButtonRef}
        vm={footerVm}
      />
      {showModals && (
        <>
          {vm.feedbackModal && <FeedbackModal vm={vm.feedbackModal.vm} />}
          <RageshakeModal vm={vm.rageshakeModal.vm} />
          <AudioControlsModal vm={audioControlsModalVm} />
          <VideoControlsModal vm={vm.videoControlsModal.vm} />
          {vm.profileModal && <ProfileModal vm={vm.profileModal.vm} />}
          <PreferencesModal vm={vm.preferencesModal.vm} />
          {developerToolsModal && (
            <DeveloperToolsModal vm={developerToolsModal.vm} />
          )}
          <RageshakeRequestModal {...rageshakeRequestModalProps} />
        </>
      )}
    </div>
  );
};

/**
 * How the tracks are captured and encoded, from Element Call's settings and
 * configuration.
 */
export function captureSettings(): CaptureSettings {
  const config = Config.get();
  const cameraSettings = advancedCamera.getValue()
    ? {
        resolution: {
          ...parseResolution(cameraResolution.getValue()),
          frameRate: cameraFramerate.getValue(),
        },
        maxBitrate: cameraBitrate.getValue(),
        maxFramerate: cameraFramerate.getValue(),
        codec: cameraCodec.getValue(),
      }
    : undefined;
  const screenConfig = config.media_quality?.screen_share;
  const screenShareSettings = advancedScreenShare.getValue()
    ? {
        resolution: {
          ...parseResolution(screenShareResolution.getValue()),
          frameRate: screenShareFramerate.getValue(),
        },
        maxBitrate: screenShareBitrate.getValue(),
        maxFramerate: screenShareFramerate.getValue(),
        codec: screenShareCodec.getValue(),
      }
    : screenConfig?.max_resolution
      ? {
          resolution: {
            width: Math.round((screenConfig.max_resolution * 16) / 9),
            height: screenConfig.max_resolution,
            frameRate: screenConfig.max_framerate ?? 30,
          },
        }
      : undefined;
  return {
    audio: {
      echoCancellation: echoCancellationSetting.getValue(),
      noiseSuppression: noiseSuppressionSetting.getValue(),
      autoGainControl: autoGainControlSetting.getValue(),
    },
    camera: cameraSettings,
    screenShare: screenShareSettings,
  };
}

/**
 * What the join needs from Element Call's configuration, settings and URL:
 * the SDK reads none of them itself. What to publish depends on the mute
 * switches and the devices, so the caller adds that.
 */
export function rtcParticipationOptions(
  urlParams: ReturnType<typeof useUrlParams>,
  stickyEventsSupported: boolean,
): Omit<RTCParticipationOptions, "publish"> {
  const config = Config.get();
  const session = config.matrix_rtc_session;
  // matrix_rtc_mode in config.json overrides the user's Developer Settings
  // choice. We merely sample the current mode here, so the user would need
  // to manually rejoin to switch to a different one.
  let matrixRTCMode =
    (config.matrix_rtc_mode as MatrixRTCMode | undefined) ??
    matrixRTCModeSetting.value$.value;
  if (matrixRTCMode === MatrixRTCMode.Matrix_2_0 && !stickyEventsSupported) {
    rootLogger.warn(
      "Homeserver does not support sticky events (MSC4354), falling back from Matrix 2.0 to compatibility mode",
    );
    matrixRTCMode = MatrixRTCMode.Compatibility;
  }
  return {
    matrixRTCMode,
    sendNotificationType: urlParams.sendNotificationType,
    callIntent: urlParams.callIntent,
    timings: {
      syncDisconnectGracePeriodMs: config.sync_disconnect_grace_period_ms,
      networkErrorRetryMs: session.network_error_retry_ms,
      membershipEventExpiryMs: session.membership_event_expiry_ms,
      keyRotationParticipantLimit: session.key_rotation_participant_limit,
      delayedLeave: session.delayed_leave,
      delegatedDelayedLeave: session.delegated_delayed_leave,
    },
    mediaQuality: config.media_quality,
    transport: customTransport.value$.value ?? undefined,
    fallbackTransport: config.livekit && {
      type: "livekit",
      livekit_service_url: config.livekit.livekit_service_url,
    },
  };
}
