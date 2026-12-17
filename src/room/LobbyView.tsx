/*
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  constant,
  type LocalMedia,
  type LocalVideoMediaTrack,
} from "@element-hq/matrixrtc-sdk";
import { Button } from "@vector-im/compound-web";
import classNames from "classnames";
import { logger } from "matrix-js-sdk/lib/logger";
import { type FC, useState, type JSX, useEffect } from "react";
import { useTranslation } from "react-i18next";

import { useAppBarPrimaryButtonIconKind } from "../AppBar";
import { AudioControlsModal } from "../AudioControlsModal";
import { InviteButton } from "../button/InviteButton";
import { LeaveToHomeLink } from "../button/LeaveToHomeLink";
import { CallFooter, type FooterSnapshot } from "../components/CallFooter";
import { createLobbyFooterViewModel } from "../components/CallFooterViewModel";
import { DeveloperToolsModal } from "../DeveloperToolsModal";
import { E2eeType } from "../e2ee/e2eeType";
import { Header, LeftNav, RightNav, RoomHeaderInfo } from "../Header";
import { useLeaveToHome } from "../LeaveToHomeContext";
import { useMediaDevices } from "../MediaDevicesContext";
import { useModalsOutsideCall } from "../ModalsOutsideCall";
import { PreferencesModal } from "../PreferencesModal";
import { type ProfileClientParts } from "../profile/useProfile";
import { ProfileModal } from "../ProfileModal";
import { type ClientRageshakeParts } from "../rageshake/collect";
import { RageshakeModal } from "../RageshakeModal";
import { type DeveloperToolsClientParts } from "../state/DeveloperToolsModalViewModel";
import {
  createLobbyMediaViewModel,
  type LobbyMediaViewModel,
} from "../state/LobbyMediaViewModel";
import { type MuteStates } from "../state/MuteStates";
import { ObservableScope } from "../state/ObservableScope";
import { type ViewModel } from "../state/ViewModel";
import { useBackgroundEffectsState$ } from "../tracks/BackgroundEffectsContext";
import { useBehavior } from "../useBehavior";
import { useCallViewKeyboardShortcuts } from "../useCallViewKeyboardShortcuts";
import { useRootSizeMatches } from "../useRootSize";
import { VideoControlsModal } from "../VideoControlsModal";
import { captureSettings } from "./InCallView";
import inCallStyles from "./InCallView.module.css";
import styles from "./LobbyView.module.css";
import { type MatrixInfo, VideoPreview } from "./VideoPreview";

const noVideoTrack = constant<LocalVideoMediaTrack | null>(null);

interface Props {
  client: ClientRageshakeParts & ProfileClientParts & DeveloperToolsClientParts;
  matrixInfo: MatrixInfo;
  /** The media to open the devices on; the join takes it over. */
  media: LocalMedia;
  muteStates: MuteStates;
  onEnter: () => void;
  enterLabel?: JSX.Element | string;
  confineToRoom: boolean;
  hideHeader: boolean;
  participantCount: number | null;
  onShareClick: (() => void) | null;
  waitingForInvite?: boolean;
}

export const LobbyView: FC<Props> = ({
  client,
  matrixInfo,
  media,
  muteStates,
  onEnter,
  enterLabel,
  confineToRoom,
  hideHeader,
  participantCount,
  onShareClick,
  waitingForInvite,
}) => {
  useEffect(() => {
    logger.info("[Lifecycle] LobbyView Component mounted");
    return (): void => {
      logger.info("[Lifecycle] LobbyView Component unmounted");
    };
  }, []);

  const { t } = useTranslation();

  useAppBarPrimaryButtonIconKind("back");
  const videoEnabled = useBehavior(muteStates.video.enabled$);
  const toggleAudio = useBehavior(muteStates.audio.toggle$);
  const toggleVideo = useBehavior(muteStates.video.toggle$);

  const modals = useModalsOutsideCall(client);
  const audioControlsModalVm = useBehavior(
    modals?.audioControlsModal.vm$ ?? constant(null),
  );
  const developerToolsModal = useBehavior(
    modals?.developerToolsModal$ ?? constant(null),
  );

  // This function incorrectly assumes that there is a camera and microphone, which is not always the case.
  // TODO: Make sure that this module is resilient when it comes to camera/microphone availability!
  // Next to the keyboard shortcuts, this is also responsible for catching escape key presses and forwarding the to mobile -> pip.
  useCallViewKeyboardShortcuts(toggleAudio, toggleVideo, null, null, null);

  // Leaving the lobby means going back to wherever the user came from, if
  // there is such a place
  const leaveToHome = useLeaveToHome();
  const hangup =
    confineToRoom || leaveToHome === null ? undefined : leaveToHome;

  const recentsButtonInFooter = useRootSizeMatches(
    ({ height }) => height <= 500,
  );
  const recentsButton = !confineToRoom && (
    <LeaveToHomeLink className={styles.recents}>
      {t("lobby.leave_button")}
    </LeaveToHomeLink>
  );

  const devices = useMediaDevices();
  const videoInputId = useBehavior(devices.videoInput.selected$)?.id;
  const backgroundEffectsState$ = useBackgroundEffectsState$();

  const [mediaVm, setMediaVm] = useState<LobbyMediaViewModel | null>(null);
  useEffect(() => {
    const mediaScope = new ObservableScope();
    setMediaVm(
      createLobbyMediaViewModel(
        mediaScope,
        media,
        muteStates,
        devices,
        captureSettings(),
        backgroundEffectsState$,
      ),
    );
    return (): void => {
      mediaScope.end();
    };
  }, [media, muteStates, devices, backgroundEffectsState$]);
  const videoTrack = useBehavior(mediaVm?.videoTrack$ ?? noVideoTrack);

  useEffect(() => {
    if (videoTrack && videoInputId === undefined) {
      // If we have a video track but no videoInputId,
      // we have to update the available devices. So that we select the first
      // available video input device as the default instead of the `""` id.
      devices.requestDeviceNames();
    }
  }, [devices, videoInputId, videoTrack]);

  const [footerVm, setFooterVm] = useState<ViewModel<FooterSnapshot> | null>(
    null,
  );
  useEffect(() => {
    if (mediaVm === null) return;
    if (modals === undefined) return;
    const footerScope = new ObservableScope();
    setFooterVm(
      createLobbyFooterViewModel(
        footerScope,
        muteStates,
        devices,
        backgroundEffectsState$,
        mediaVm.videoTrack$,
        modals.rageshakeModal.show,
        modals.audioControlsModal.show,
        modals.videoControlsModal.show,
        modals.preferencesModal.show,
        developerToolsModal?.show ?? null,
        hangup,
        // Logo and header are connected: only show the logo in SPA with header.
        !hideHeader,
      ),
    );
    return (): void => {
      footerScope.end();
    };
  }, [
    devices,
    backgroundEffectsState$,
    hangup,
    hideHeader,
    mediaVm,
    muteStates,
    modals,
    developerToolsModal,
  ]);

  // TODO: Unify this component with InCallView, so we can get slick joining
  // animations and don't have to feel bad about reusing its CSS
  return (
    <>
      <div className={classNames(styles.room, inCallStyles.inRoom)}>
        {!hideHeader && (
          <Header>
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
              {onShareClick !== null && <InviteButton onClick={onShareClick} />}
            </RightNav>
          </Header>
        )}
        <div className={styles.content}>
          <VideoPreview
            matrixInfo={matrixInfo}
            videoEnabled={videoEnabled}
            videoTrack={videoTrack}
          >
            <Button
              className={classNames(styles.join, {
                [styles.wait]: waitingForInvite,
              })}
              size={waitingForInvite ? "md" : "lg"}
              disabled={waitingForInvite}
              onClick={() => {
                if (!waitingForInvite) onEnter();
              }}
              data-testid="lobby_joinCall"
            >
              {enterLabel ?? t("lobby.join_button")}
            </Button>
          </VideoPreview>
          {!recentsButtonInFooter && recentsButton}
        </div>
        {footerVm !== null && (
          <CallFooter vm={footerVm}>
            {recentsButtonInFooter && recentsButton}
          </CallFooter>
        )}
      </div>
      {modals && (
        <>
          <RageshakeModal vm={modals.rageshakeModal.vm} />
          {audioControlsModalVm && (
            <AudioControlsModal vm={audioControlsModalVm} />
          )}
          <VideoControlsModal vm={modals.videoControlsModal.vm} />
          {modals.profileModal && <ProfileModal vm={modals.profileModal.vm} />}
          <PreferencesModal vm={modals.preferencesModal.vm} />
          {developerToolsModal && (
            <DeveloperToolsModal vm={developerToolsModal.vm} />
          )}
        </>
      )}
    </>
  );
};
