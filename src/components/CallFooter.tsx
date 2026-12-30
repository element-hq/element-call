/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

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
import {
  type FC,
  type JSX,
  type Ref,
  useMemo,
  useState,
  type ReactNode,
  useRef,
} from "react";
import { useTranslation } from "react-i18next";

import {
  EndCallButton,
  ShareScreenButton,
  OverflowButton,
  ReactionToggleButton,
  LoudspeakerButton,
  type ReactionData,
} from "../button";
import LogoMark from "../icons/LogoMark.svg?react";
import LogoType from "../icons/LogoType.svg?react";
import { LayoutSwitch } from "../room/LayoutSwitch";
import { ServiceInterruptions } from "../ServiceInterruptions";
import { type Behavior } from "../state/Behavior";
import { type LayoutSwitchViewModel } from "../state/LayoutSwitchViewModel";
import { type ServiceInterruptionsViewModel } from "../state/ServiceInterruptionsViewModel";
import { type ViewModel } from "../state/ViewModel";
import { useBehavior } from "../useBehavior";
import styles from "./CallFooter.module.css";
import { LowBandwidthIndicator } from "./LowBandwidthIndicator";
import { type LowBandwidthIndicatorViewModel } from "./LowBandwidthIndicatorViewModel";
import { MediaMenuButton } from "./MediaMenuButton";
import { type MediaMenuViewModel } from "./MediaMenuViewModel";
import { PoorConnectionHint } from "./PoorConnectionHint";
import { type PoorConnectionHintViewModel } from "./PoorConnectionHintViewModel";

export interface AudioOutputSwitcher {
  targetOutput: string;
  switch: () => void;
}

export interface LowBandwidthModeToggle {
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
}

/**
 * The Snapshot combines all fields required to populate the view.
 *
 * It is a combination of Actions and State.
 * All Actions and State will be wrapped in behaviors.
 * This has the advantage that actions can mutate.
 * (example: a device gets disconnected, the switch action is not possible anymore, the action becomes undefined)
 * With it being reactive we can use the existence of the action to update the rendering without
 * requiring additional state.
 *
 * Comment: It might not make sense to separate the two interfaces. Hence the separation
 * just happens on the syntax level with the `type = ... & ...` notation.
 */
export type FooterSnapshot = FooterActions & FooterState;
export interface FooterActions {
  toggleScreenSharing: (() => void) | undefined;
  showFeedbackModal: (() => void) | undefined;
  showRageshakeModal: (() => void) | undefined;
  showAudioControlsModal: (() => void) | undefined;
  showVideoControlsModal: (() => void) | undefined;
  showPreferencesModal: (() => void) | undefined;
  showDeveloperToolsModal: (() => void) | undefined;
  /** Also controls if the hangup button is visible */
  hangup: (() => void) | undefined;
}

// we do not use any ? optional properties so that the vm type is including all fields.
export interface FooterState {
  audioMenuVm: MediaMenuViewModel;
  cameraMenuVm: MediaMenuViewModel;
  showFooter: boolean;

  /* This is needed for WindowMode = "flat" */
  hideControls: boolean;
  /** The footer should be used as an overlay.
   * (Over the Call Grid) This saves spaces on small screens. */
  asOverlay: boolean;
  showModals: boolean;

  toastStyle: "overlay" | "inline";
  buttonSize: "md" | "lg";
  buttonsBackground: "transparent" | "solid";
  showLogo: boolean;

  layoutSwitchVm: LayoutSwitchViewModel | undefined;

  sharingScreen: boolean;
  /**
   * Whether screen sharing is temporarily unavailable, and if so, why.
   */
  screenSharingUnavailable:
    | { reason: "low_bandwidth_mode" | "service_interruption" }
    | undefined;

  audioOutputSwitcher: AudioOutputSwitcher | undefined;

  reactionIdentifier: string | undefined;
  reactionData: ReactionData | undefined;
  /**
   * Whether reactions are temporarily unavailable.
   */
  reactionsUnavailable: boolean;

  lowBandwidthMode: LowBandwidthModeToggle | undefined;

  lowBandwidthIndicatorVm: LowBandwidthIndicatorViewModel | undefined;
  poorConnectionHintVm: PoorConnectionHintViewModel | undefined;
  serviceInterruptionsVm: ServiceInterruptionsViewModel | undefined;

  // debug stuff
  debugTileLayout: boolean;
  tileStoreGeneration: number | undefined;
}

export interface FooterProps {
  className?: string;
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
  vm: ViewModel<FooterSnapshot>;
}

export const CallFooter: FC<FooterProps> = ({
  className,
  ref,
  children,
  vm,
}) => {
  const { t } = useTranslation();
  const [overflowOpen, setOverflowOpen] = useState(false);
  const cameraButtonRef = useRef<HTMLButtonElement>(null);
  const lowBandwidthFocusRef = useRef<HTMLButtonElement>(null);

  const asOverlay = useBehavior(vm.asOverlay$);
  const showFooter = useBehavior(vm.showFooter$);
  const hideControls = useBehavior(vm.hideControls$);
  const showModals = useBehavior(vm.showModals$);
  const layoutSwitchVm = useBehavior(vm.layoutSwitchVm$);
  const audioMenuVm = useBehavior(vm.audioMenuVm$);
  const cameraMenuVm = useBehavior(vm.cameraMenuVm$);
  const showFeedbackModal = useBehavior(vm.showFeedbackModal$);
  const showRageshakeModal = useBehavior(vm.showRageshakeModal$);
  const showAudioControlsModal = useBehavior(vm.showAudioControlsModal$);
  const showVideoControlsModal = useBehavior(vm.showVideoControlsModal$);
  const showPreferencesModal = useBehavior(vm.showPreferencesModal$);
  const showDeveloperToolsModal = useBehavior(vm.showDeveloperToolsModal$);
  const sharingScreen = useBehavior(vm.sharingScreen$);
  const toggleScreenSharing = useBehavior(vm.toggleScreenSharing$);
  const screenSharingUnavailable = useBehavior(vm.screenSharingUnavailable$);
  const reactionIdentifier = useBehavior(vm.reactionIdentifier$);
  const reactionData = useBehavior(vm.reactionData$);
  const reactionsUnavailable = useBehavior(vm.reactionsUnavailable$);
  const lowBandwidthMode = useBehavior(vm.lowBandwidthMode$);
  const audioOutputSwitcher = useBehavior(vm.audioOutputSwitcher$);
  const hangup = useBehavior(vm.hangup$);
  const debugTileLayout = useBehavior(vm.debugTileLayout$);
  const toastStyle = useBehavior(vm.toastStyle$);
  const buttonSize = useBehavior(vm.buttonSize$);
  const buttonsBackground = useBehavior(vm.buttonsBackground$);
  const showLogo = useBehavior(vm.showLogo$);
  const lowBandwidthIndicatorVm = useBehavior(vm.lowBandwidthIndicatorVm$);
  const poorConnectionHintVm = useBehavior(vm.poorConnectionHintVm$);
  const serviceInterruptionsVm = useBehavior(vm.serviceInterruptionsVm$);

  const buttons: JSX.Element[] = [];
  const overflowItems: JSX.Element[] = [];

  buttons.push(
    <MediaMenuButton
      key="audio"
      kind="audio"
      vm={audioMenuVm}
      size={buttonSize}
    />,
    <MediaMenuButton
      key="video"
      kind="video"
      vm={cameraMenuVm}
      size={buttonSize}
      buttonRef={cameraButtonRef}
    />,
  );

  if (toggleScreenSharing !== undefined) {
    buttons.push(
      <ShareScreenButton
        size={buttonSize}
        key="share_screen"
        className={styles.shareScreen}
        enabled={sharingScreen ?? false}
        onClick={toggleScreenSharing}
        unavailable={
          screenSharingUnavailable && {
            reason: "described",
            description:
              screenSharingUnavailable.reason === "low_bandwidth_mode"
                ? t("low_bandwidth_mode.screen_share_unavailable")
                : t("screen_sharing_unavailable"),
          }
        }
        data-testid="incall_screenshare"
      />,
    );
  }

  // Reaction button contains a pretty large menu, so treat it like a modal
  if (reactionIdentifier && reactionData && showModals) {
    buttons.push(
      <ReactionToggleButton
        size={buttonSize}
        reactionData={reactionData}
        key="raise_hand"
        className={styles.raiseHand}
        identifier={reactionIdentifier}
        unavailable={
          reactionsUnavailable
            ? { reason: "described", description: t("reactions_unavailable") }
            : undefined
        }
      />,
    );
  }

  // In this PR we just move the button to the bottom bar. We do not yet update its appearance
  const audioOutputButton = useMemo(() => {
    if (audioOutputSwitcher === undefined) return undefined;
    return (
      <LoudspeakerButton
        size={buttonSize}
        onClick={() => audioOutputSwitcher.switch()}
        loudspeakerModeEnabled={audioOutputSwitcher.targetOutput === "earpiece"}
      />
    );
  }, [audioOutputSwitcher, buttonSize]);

  if (audioOutputButton) buttons.push(audioOutputButton);

  if (layoutSwitchVm !== undefined) {
    buttons.push(
      <LayoutSwitch
        key="layout"
        vm={layoutSwitchVm}
        className={styles.layout}
        size={buttonSize}
      />,
    );
  }

  if (showFeedbackModal !== undefined) {
    overflowItems.push(
      <MenuItem
        key="feedback"
        Icon={EditIcon}
        label={t("feedback.send")}
        onSelect={showFeedbackModal}
      />,
    );
  }
  if (showRageshakeModal !== undefined) {
    overflowItems.push(
      <MenuItem
        key="rageshake"
        Icon={ChatProblemIcon}
        label={t("rageshake.title")}
        onSelect={showRageshakeModal}
      />,
    );
  }
  if (showAudioControlsModal !== undefined) {
    overflowItems.push(
      <MenuItem
        key="audio"
        Icon={MicOnIcon}
        label={t("common.audio_controls")}
        onSelect={showAudioControlsModal}
      />,
    );
  }
  if (showVideoControlsModal !== undefined) {
    overflowItems.push(
      <MenuItem
        key="video"
        Icon={VideoCallIcon}
        label={t("common.video_controls")}
        onSelect={showVideoControlsModal}
      />,
    );
  }
  if (lowBandwidthMode !== undefined) {
    overflowItems.push(
      <ToggleMenuItem
        key="low_bandwidth"
        Icon={VideoCallOffIcon}
        label={t("low_bandwidth_mode.switch_label")}
        checked={lowBandwidthMode.enabled}
        onSelect={(e) => {
          e.preventDefault();
          lowBandwidthMode.setEnabled(!lowBandwidthMode.enabled);
        }}
      />,
    );
  }
  if (showPreferencesModal !== undefined) {
    overflowItems.push(
      <MenuItem
        key="preferences"
        Icon={PreferencesIcon}
        label={t("common.preferences")}
        onSelect={showPreferencesModal}
      />,
    );
  }
  if (showDeveloperToolsModal !== undefined) {
    overflowItems.push(
      <MenuItem
        key="developer_tools"
        Icon={CodeIcon}
        label={t("developer_mode.title")}
        onSelect={showDeveloperToolsModal}
      />,
    );
  }

  if (overflowItems.length > 0) {
    buttons.push(
      <Menu
        key="overflow"
        title={t("common.more")}
        open={overflowOpen}
        onOpenChange={setOverflowOpen}
        trigger={
          <OverflowButton size={buttonSize} data-testid="incall_overflow" />
        }
      >
        {overflowItems}
      </Menu>,
    );
  }

  if (hangup)
    buttons.push(
      <EndCallButton
        size={buttonSize}
        key="end_call"
        onClick={hangup}
        data-testid="incall_leave"
      />,
    );

  const logoDebugContainer = (
    <div className={styles.logo}>
      {showLogo && (
        <>
          <LogoMark width={24} height={24} aria-hidden />
          <LogoType
            width={80}
            height={11}
            aria-label={import.meta.env.VITE_PRODUCT_NAME || "Element Call"}
          />
        </>
      )}
      {debugTileLayout ? (
        <TilesDebugInfo generation$={vm.tileStoreGeneration$} />
      ) : undefined}
    </div>
  );

  return (
    <div
      ref={ref}
      data-toast-style={toastStyle}
      data-testid="footer-container"
      className={classNames(className, styles.footer, {
        [styles.overlay]: asOverlay,
        [styles.hidden]: !showFooter,
      })}
    >
      <div className={styles.toasts}>
        {lowBandwidthIndicatorVm && (
          <LowBandwidthIndicator
            vm={lowBandwidthIndicatorVm}
            focusAfterCancel={cameraButtonRef}
            focusRef={lowBandwidthFocusRef}
          />
        )}
        {poorConnectionHintVm && (
          <PoorConnectionHint
            vm={poorConnectionHintVm}
            focusAfterTurnOn={lowBandwidthFocusRef}
          />
        )}
        {serviceInterruptionsVm && (
          <ServiceInterruptions vm={serviceInterruptionsVm} />
        )}
      </div>
      <div className={styles.logoContainer}>
        {children}
        {(showLogo || debugTileLayout) && logoDebugContainer}
      </div>
      {!hideControls && (
        <div
          className={styles.buttons}
          data-size={buttonSize}
          data-background={buttonsBackground}
        >
          {buttons}
        </div>
      )}
    </div>
  );
};

interface TilesDebugInfoProps {
  generation$: Behavior<number | undefined>;
}

// Isolated in its own component since the layout generation updates frequently
// and we can avoid re-rendering the footer this way
const TilesDebugInfo: FC<TilesDebugInfoProps> = ({ generation$ }) => {
  const generation = useBehavior(generation$);
  return `Tiles generation: ${generation}`;
};
