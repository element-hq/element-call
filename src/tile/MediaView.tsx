/*
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type VideoMediaTrack } from "@element-hq/matrixrtc-sdk";
import { animated } from "@react-spring/web";
import { ErrorSolidIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import { InlineSpinner, Text, Tooltip } from "@vector-im/compound-web";
import classNames from "classnames";
import { type Transport } from "matrix-js-sdk/lib/matrixrtc";
import {
  type ComponentProps,
  type FC,
  type ReactNode,
  type SyntheticEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { Avatar } from "../Avatar";
import videoPlaceholder from "../graphics/video-placeholder.gif";
import { type ReactionOption } from "../reactions";
import { RaisedHandIndicator } from "../reactions/RaisedHandIndicator";
import { ReactionIndicator } from "../reactions/ReactionIndicator";
import { RTCConnectionStats } from "../RTCConnectionStats";
import {
  showConnectionStats as showConnectionStatsSetting,
  showHandRaisedTimer,
  useSetting,
} from "../settings";
import { autoVideoFit } from "../utils/videoFit";
import styles from "./MediaView.module.css";

interface Props extends ComponentProps<typeof animated.div> {
  className?: string;
  style?: ComponentProps<typeof animated.div>["style"];
  targetWidth: number;
  targetHeight: number;
  video: VideoMediaTrack | undefined;
  /**
   * How to fit the video content inside the tile. When undefined, MediaView
   * chooses a smart default based on the aspect ratios of the tile and video.
   */
  videoFit?: "cover" | "contain";
  mirror: boolean;
  soundWaves?: boolean;
  userId: string;
  videoEnabled: boolean;
  unencryptedWarning: boolean;
  status?: ReactNode;
  showNameTags: boolean;
  nameTagLeadingIcon?: ReactNode;
  displayName: string;
  mxcAvatarUrl: string | undefined;
  avatarStyle?: "solid" | "translucent";
  background?: "solid" | "transparent";
  focusable: boolean;
  primaryButton?: ReactNode;
  raisedHandTime?: Date;
  currentReaction?: ReactionOption;
  raisedHandOnClick?: () => void;
  waitingForMedia?: boolean;
  /**
   * Whether this media is waiting for its connection to come back:
   * - true: a spinner leads the name tag in place of `nameTagLeadingIcon`.
   *   A tile with no name tag shows the spinner over its dimmed avatar, or
   *   alone in place of its video.
   * - false: the tile shows its media as usual.
   */
  reconnecting?: boolean;
  /**
   * What the spinner says about itself when hovered or focused. Without it
   * the spinner has no tooltip.
   */
  reconnectingTooltip?: string;
  audioStreamStats?: RTCInboundRtpStreamStats | RTCOutboundRtpStreamStats;
  videoStreamStats?: RTCInboundRtpStreamStats | RTCOutboundRtpStreamStats;
  rtcBackendIdentity?: string;
  /**
   * The member's transport, mainly for debugging purposes.
   */
  transport?: Transport;
  /**
   * Called whenever the aspect ratio of the video content becomes known or
   * otherwise changes.
   */
  setVideoAspectRatio?: (ratio: number) => void;
}

export const MediaView: FC<Props> = ({
  ref,
  className,
  style,
  targetWidth,
  targetHeight,
  video,
  videoFit,
  mirror,
  soundWaves,
  userId,
  videoEnabled,
  unencryptedWarning,
  showNameTags,
  nameTagLeadingIcon,
  displayName,
  mxcAvatarUrl,
  avatarStyle = "solid",
  background = "solid",
  focusable,
  primaryButton,
  status,
  raisedHandTime,
  currentReaction,
  raisedHandOnClick,
  waitingForMedia,
  reconnecting = false,
  reconnectingTooltip,
  audioStreamStats,
  videoStreamStats,
  rtcBackendIdentity,
  transport,
  setVideoAspectRatio: setTheirVideoAspectRatio,
  ...props
}) => {
  const { t } = useTranslation();
  const [handRaiseTimerVisible] = useSetting(showHandRaisedTimer);
  const [showConnectionStats] = useSetting(showConnectionStatsSetting);

  const avatarSize = Math.round(
    Math.min(targetWidth, targetHeight) *
      (soundWaves === undefined ? 0.5 : 0.38),
  );

  const [videoAspectRatio, setOurVideoAspectRatio] = useState<number>(NaN);
  const tileAspectRatio = targetWidth / targetHeight;

  // Propagate video dimensions
  const setVideoAspectRatio = (ratio: number) => {
    setOurVideoAspectRatio(ratio);
    setTheirVideoAspectRatio?.(ratio);
  };
  const videoElement = useRef<HTMLVideoElement | null>(null);
  const videoRef = (el: HTMLVideoElement | null) => {
    videoElement.current = el;
    if (el !== null) setVideoAspectRatio(el.videoWidth / el.videoHeight);
  };
  const onResize = (ev: SyntheticEvent<HTMLVideoElement>) =>
    setVideoAspectRatio(
      ev.currentTarget.videoWidth / ev.currentTarget.videoHeight,
    );
  // The SDK plays the track on the element and watches its size, so the
  // element has to be handed back before it leaves the DOM
  useEffect(() => {
    const el = videoElement.current;
    if (video === undefined || el === null) return;
    video.attach(el);
    return (): void => video.detach(el);
  }, [video]);

  const nameTagShown = showNameTags && targetWidth >= 100;
  const videoShown = video !== undefined && videoEnabled;
  const reconnectingOverMedia = reconnecting && !nameTagShown;
  const reconnectingSpinner = (size: number): ReactNode => {
    const spinner = (
      <InlineSpinner
        size={size}
        className={styles.reconnectingSpinner}
        role="img"
        aria-label={t("common.reconnecting")}
      />
    );
    return reconnectingTooltip === undefined ? (
      spinner
    ) : (
      <Tooltip
        description={reconnectingTooltip}
        placement="bottom"
        isTriggerInteractive={false}
        nonInteractiveTriggerTabIndex={focusable ? undefined : -1}
      >
        {spinner}
      </Tooltip>
    );
  };

  const warnings = unencryptedWarning && (
    <Tooltip
      label={t("common.unencrypted")}
      placement="bottom"
      isTriggerInteractive={false}
      nonInteractiveTriggerTabIndex={focusable ? undefined : -1}
    >
      <ErrorSolidIcon
        width={20}
        height={20}
        className={styles.errorIcon}
        role="img"
        aria-label={t("common.unencrypted")}
      />
    </Tooltip>
  );

  return (
    <animated.div
      className={classNames(styles.media, className, {
        [styles.mirror]: mirror,
      })}
      style={style}
      ref={ref}
      data-testid="videoTile"
      data-video-enabled={video && videoEnabled}
      data-video-fit={
        videoFit ?? autoVideoFit(videoAspectRatio, tileAspectRatio)
      }
      data-background={background}
      {...props}
    >
      <div className={styles.bg}>
        {soundWaves !== undefined && (
          <div className={styles.waves} data-visible={soundWaves}>
            <div className={styles.wave} />
            <div className={styles.wave} />
            <div className={styles.wave} />
            <div className={styles.speakingBorder} />
          </div>
        )}
        <Avatar
          id={userId}
          name={displayName}
          size={avatarSize}
          src={mxcAvatarUrl}
          data-style={reconnectingOverMedia ? "translucent" : avatarStyle}
          className={styles.avatar}
          style={{ display: videoShown ? "none" : "initial" }}
        />
        {video !== undefined && (
          // A live camera has no captions to offer
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <video
            // There's no reason for this to be focusable
            tabIndex={-1}
            disablePictureInPicture
            data-testid="video"
            data-source={video.source}
            // Set the placeholder to a small transparent image. (On Android web
            // views the default poster image is particularly ugly.)
            poster={videoPlaceholder}
            ref={videoRef}
            onResize={onResize}
          />
        )}
        {reconnectingOverMedia && videoShown && (
          <div
            className={styles.reconnectingCover}
            data-testid="reconnecting_cover"
          />
        )}
      </div>
      <div className={styles.fg}>
        {reconnectingOverMedia && (
          <div className={styles.reconnecting}>
            {reconnectingSpinner(
              videoShown ? 20 : Math.min(32, Math.max(20, avatarSize / 4)),
            )}
          </div>
        )}
        <div className={styles.reactions}>
          <RaisedHandIndicator
            raisedHandTime={raisedHandTime}
            miniature={avatarSize < 96}
            showTimer={handRaiseTimerVisible}
            onClick={raisedHandOnClick}
            tabIndex={focusable ? undefined : -1}
          />
          {currentReaction && (
            <ReactionIndicator
              miniature={avatarSize < 96}
              emoji={currentReaction.emoji}
            />
          )}
        </div>
        {waitingForMedia && (
          <div className={styles.status}>
            {t("video_tile.waiting_for_media")}
            {showConnectionStats ? " " + rtcBackendIdentity : ""}
          </div>
        )}
        {showConnectionStats && (
          <>
            <RTCConnectionStats
              audio={audioStreamStats}
              video={videoStreamStats}
              transport={transport}
              rtcBackendIdentity={rtcBackendIdentity}
            />
          </>
        )}
        {status && <div className={styles.status}>{status}</div>}
        {/* TODO: Bring this back once encryption status is less broken */}
        {/*encryptionStatus !== EncryptionStatus.Okay && (
            <div className={styles.status}>
              <Text as="span" size="sm" weight="medium" className={styles.name}>
                {encryptionStatus === EncryptionStatus.Connecting &&
                  t("e2ee_encryption_status.connecting")}
                {encryptionStatus === EncryptionStatus.KeyMissing &&
                  t("e2ee_encryption_status.key_missing")}
                {encryptionStatus === EncryptionStatus.KeyInvalid &&
                  t("e2ee_encryption_status.key_invalid")}
                {encryptionStatus === EncryptionStatus.PasswordInvalid &&
                  t("e2ee_encryption_status.password_invalid")}
              </Text>
            </div>
          )*/}
        {nameTagShown ? (
          <div className={styles.nameTag}>
            {reconnecting ? reconnectingSpinner(20) : nameTagLeadingIcon}
            <Text
              as="span"
              size="sm"
              weight="medium"
              className={styles.name}
              data-testid="name_tag"
            >
              {displayName}
            </Text>
            {warnings}
          </div>
        ) : (
          warnings
        )}
        {primaryButton}
      </div>
    </animated.div>
  );
};

MediaView.displayName = "MediaView";
