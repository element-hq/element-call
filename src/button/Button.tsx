/*
Copyright 2022-2024 New Vector Ltd.
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  MicOnSolidIcon,
  MicOffSolidIcon,
  SpinnerIcon,
  VideoCallSolidIcon,
  VideoCallOffSolidIcon,
  EndCallIcon,
  ShareScreenSolidIcon,
  OverflowHorizontalIcon,
  OverflowVerticalIcon,
  VolumeOnSolidIcon,
  VolumeOffSolidIcon,
  SettingsSolidIcon,
  GridIcon,
  SpotlightViewIcon,
  RaisedHandSolidIcon,
  ReactionSolidIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";
import {
  Button as CpdButton,
  IconButton,
  Tooltip,
} from "@vector-im/compound-web";
import classNames from "classnames";
import {
  cloneElement,
  type ComponentProps,
  type ComponentPropsWithoutRef,
  type FC,
  type ReactElement,
  useId,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { NoPermissionPopover } from "../components/NoPermissionPopover";
import ErrorSolidIcon from "../icons/ErrorSolid.svg?react";
import { platform } from "../Platform";
import { type LayoutMode } from "../state/LayoutSwitchViewModel";
import { useAnnouncement } from "../useAnnouncement";
import styles from "./Button.module.css";

/** Unavailable, and the button's own tooltip says why. */
export interface DescribedUnavailable {
  reason: "described";
  description: string;
}

/**
 * The app may not use the device, which is then off. The button is badged,
 * and pressing it opens a popover saying so.
 */
export interface PermissionDenied {
  reason: "permissionDenied";
  /** Takes the user to where they can allow it. Undefined leaves the popover's button out. */
  onUpdateSettings: (() => void) | undefined;
}

/**
 * Why what a button does is unavailable for now. The button stays reachable,
 * and pressing it says why instead of doing it.
 */
export type Unavailable = DescribedUnavailable | PermissionDenied;

interface MicButtonProps extends ComponentProps<"button"> {
  enabled: boolean;
  busy?: boolean;
  size?: "md" | "lg";
  unavailable?: Unavailable;
}

export const MicButton: FC<MicButtonProps> = ({
  enabled,
  busy,
  unavailable,
  ...props
}) => {
  const { t } = useTranslation();
  const Icon = busy ? SpinnerIcon : enabled ? MicOnSolidIcon : MicOffSolidIcon;
  const label = enabled
    ? t("mute_microphone_button_label")
    : t("unmute_microphone_button_label");

  const button = (
    <CpdButton
      iconOnly
      Icon={Icon}
      kind={enabled ? "secondary" : "primary"}
      role="switch"
      aria-checked={enabled}
      {...props}
      aria-busy={busy}
      className={classNames(props.className, {
        [styles.rotate]: !!busy,
      })}
      disabled={props.disabled || busy}
    />
  );
  return unavailable?.reason === "permissionDenied" ? (
    <PermissionDeniedOverlay
      kind="audio"
      label={label}
      onUpdateSettings={unavailable.onUpdateSettings}
    >
      {button}
    </PermissionDeniedOverlay>
  ) : (
    <UnavailableTooltip label={label} unavailable={unavailable}>
      {button}
    </UnavailableTooltip>
  );
};

interface VideoButtonProps extends ComponentProps<"button"> {
  enabled: boolean;
  busy?: boolean;
  size?: "md" | "lg";
  unavailable?: Unavailable;
}

export const VideoButton: FC<VideoButtonProps> = ({
  enabled,
  busy,
  unavailable,
  ...props
}) => {
  const { t } = useTranslation();
  const Icon = busy
    ? SpinnerIcon
    : enabled
      ? VideoCallSolidIcon
      : VideoCallOffSolidIcon;
  const label = enabled
    ? t("stop_video_button_label")
    : t("start_video_button_label");

  const button = (
    <CpdButton
      iconOnly
      Icon={Icon}
      kind={enabled ? "secondary" : "primary"}
      role="switch"
      aria-checked={enabled}
      {...props}
      aria-busy={busy}
      className={classNames(props.className, {
        [styles.rotate]: !!busy,
      })}
      disabled={props.disabled || busy}
    />
  );
  return unavailable?.reason === "permissionDenied" ? (
    <PermissionDeniedOverlay
      kind="video"
      label={label}
      onUpdateSettings={unavailable.onUpdateSettings}
    >
      {button}
    </PermissionDeniedOverlay>
  ) : (
    <UnavailableTooltip label={label} unavailable={unavailable}>
      {button}
    </UnavailableTooltip>
  );
};

interface ShareScreenButtonProps extends ComponentPropsWithoutRef<"button"> {
  enabled: boolean;
  size: "md" | "lg";
  unavailable?: DescribedUnavailable;
}

export const ShareScreenButton: FC<ShareScreenButtonProps> = ({
  enabled,
  unavailable,
  ...props
}) => {
  const { t } = useTranslation();
  const label = enabled
    ? t("stop_screenshare_button_label")
    : t("screenshare_button_label");

  return (
    <UnavailableTooltip label={label} unavailable={unavailable}>
      <CpdButton
        iconOnly
        Icon={ShareScreenSolidIcon}
        kind={enabled ? "primary" : "secondary"}
        role="switch"
        aria-checked={enabled}
        {...props}
      />
    </UnavailableTooltip>
  );
};

interface ReactionsButtonProps extends ComponentPropsWithoutRef<"button"> {
  raised: boolean;
  open: boolean;
  unavailable?: DescribedUnavailable;
}

export const ReactionsButton: FC<ReactionsButtonProps> = ({
  raised,
  open,
  unavailable,
  ...props
}) => {
  const { t } = useTranslation();

  return (
    <UnavailableTooltip label={t("common.reactions")} unavailable={unavailable}>
      <CpdButton
        aria-expanded={open}
        aria-haspopup
        kind={raised || open ? "primary" : "secondary"}
        iconOnly
        Icon={raised ? RaisedHandSolidIcon : ReactionSolidIcon}
        {...props}
      />
    </UnavailableTooltip>
  );
};

interface PermissionDeniedOverlayProps {
  kind: "audio" | "video";
  label: string;
  onUpdateSettings: (() => void) | undefined;
  children: ReactElement<ComponentPropsWithoutRef<"button">>;
}

/**
 * The device's switch, disabled and badged, under a button of the same shape
 * that opens the popover saying why. The switch is inert, so that the
 * overlay is the one control left to press, focus and announce.
 */
const PermissionDeniedOverlay: FC<PermissionDeniedOverlayProps> = ({
  kind,
  label,
  onUpdateSettings,
  children,
}) => {
  const [open, setOpen] = useState(false);
  return (
    <span className={styles.permissionDenied}>
      {cloneElement(children, { disabled: true, inert: true })}
      <NoPermissionPopover
        kind={kind}
        trigger={<PermissionDeniedTrigger label={label} />}
        open={open}
        onOpenChange={setOpen}
        onUpdateSettings={onUpdateSettings}
      />
      <ErrorSolidIcon
        className={styles.permissionDeniedBadge}
        width={20}
        height={20}
        // This information is also conveyed by the overlay's caption
        aria-hidden
      />
    </span>
  );
};

interface PermissionDeniedTriggerProps extends ComponentProps<"button"> {
  label: string;
}

/** The overlay. Spreads its props, as a popover trigger has to. */
const PermissionDeniedTrigger: FC<PermissionDeniedTriggerProps> = ({
  label,
  className,
  ...props
}) => {
  const { t } = useTranslation();
  return (
    <Tooltip label={label} caption={t("no_permission.title")}>
      <button
        type="button"
        className={classNames(styles.permissionDeniedTrigger, className)}
        {...props}
      />
    </Tooltip>
  );
};

interface UnavailableTooltipProps {
  label: string;
  unavailable: DescribedUnavailable | undefined;
  children: ReactElement<ComponentPropsWithoutRef<"button">>;
}

/**
 * The button's tooltip: its label, or while it is unavailable the reason.
 * The button is then not disabled: a disabled button drops its clicks, and a
 * tap is the only way a touch screen has to ask why.
 */
const UnavailableTooltip: FC<UnavailableTooltipProps> = ({
  label,
  unavailable,
  children,
}) => {
  const descriptionId = useId();
  const [open, setOpen] = useState(false);
  const [liveRegion, announce] = useAnnouncement();
  if (unavailable === undefined)
    return <Tooltip label={label}>{children}</Tooltip>;

  const { description } = unavailable;
  // The hover and focus Compound gives a tooltip are off once it is
  // controlled, which it has to be to open on a tap
  const button = cloneElement(children, {
    "aria-label": label,
    "aria-disabled": true,
    "aria-describedby": descriptionId,
    disabled: undefined,
    onClick: () => {
      setOpen(true);
      announce(description);
    },
    onPointerEnter: (e) => {
      if (e.pointerType !== "touch") setOpen(true);
    },
    onPointerLeave: (e) => {
      if (e.pointerType !== "touch") setOpen(false);
    },
    onFocus: () => setOpen(true),
    onBlur: () => setOpen(false),
  });
  return (
    <>
      <Tooltip
        description={description}
        open={open}
        onOpenChange={setOpen}
        maxLines={4}
      >
        {button}
      </Tooltip>
      <span id={descriptionId} hidden>
        {description}
      </span>
      {liveRegion}
    </>
  );
};

interface EndCallButtonProps extends ComponentPropsWithoutRef<"button"> {
  size?: "md" | "lg";
}

export const EndCallButton: FC<EndCallButtonProps> = (props) => {
  const { t } = useTranslation();

  return (
    <Tooltip label={t("hangup_button_label")}>
      <CpdButton iconOnly Icon={EndCallIcon} destructive {...props} />
    </Tooltip>
  );
};

interface LoudspeakerButtonProps extends ComponentPropsWithoutRef<"button"> {
  size?: "md" | "lg";
  loudspeakerModeEnabled: boolean;
}

export const LoudspeakerButton: FC<LoudspeakerButtonProps> = ({
  loudspeakerModeEnabled,
  ...props
}) => {
  const { t } = useTranslation();
  // if the target is the earpice, we are currently in loudspeaker mode.
  const label = loudspeakerModeEnabled
    ? t("settings.devices.loudspeaker")
    : t("settings.devices.handset");
  return (
    <Tooltip label={label}>
      <CpdButton
        iconOnly
        Icon={loudspeakerModeEnabled ? VolumeOnSolidIcon : VolumeOffSolidIcon}
        {...props}
        kind={loudspeakerModeEnabled ? "secondary" : "primary"}
        aria-checked={loudspeakerModeEnabled}
      />
    </Tooltip>
  );
};

interface LayoutSwitchButtonProps extends ComponentPropsWithoutRef<"button"> {
  layout: LayoutMode;
}

export const LayoutSwitchButton: FC<LayoutSwitchButtonProps> = ({
  layout,
  ...props
}) => {
  const { t } = useTranslation();
  return (
    <Tooltip label={t("action.adjust_view")}>
      <CpdButton
        iconOnly
        Icon={layout === "grid" ? GridIcon : SpotlightViewIcon}
        kind="secondary"
        {...props}
      />
    </Tooltip>
  );
};

interface SettingsIconButtonProps extends ComponentPropsWithoutRef<"button"> {
  kind?: "secondary" | "primary";
}

export const SettingsIconButton: FC<SettingsIconButtonProps> = (props) => {
  const { t } = useTranslation();
  return (
    <Tooltip label={t("common.settings")}>
      <IconButton {...props}>
        <SettingsSolidIcon aria-hidden />
      </IconButton>
    </Tooltip>
  );
};

interface OverflowButtonProps extends ComponentPropsWithoutRef<"button"> {
  size?: "md" | "lg";
}

export const OverflowButton: FC<OverflowButtonProps> = (props) => {
  const { t } = useTranslation();
  return (
    <Tooltip label={t("common.more")}>
      <CpdButton
        iconOnly
        Icon={
          platform === "android" ? OverflowVerticalIcon : OverflowHorizontalIcon
        }
        kind={"secondary"}
        {...props}
      />
    </Tooltip>
  );
};
