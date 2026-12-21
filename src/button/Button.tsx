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

import ErrorSolidIcon from "../icons/ErrorSolid.svg?react";
import { platform } from "../Platform";
import { type LayoutMode } from "../state/LayoutSwitchViewModel";
import { useAnnouncement } from "../useAnnouncement";
import styles from "./Button.module.css";

interface MicButtonProps extends ComponentProps<"button"> {
  enabled: boolean;
  busy?: boolean;
  size?: "md" | "lg";
  /**
   * Whether the app may not use the microphone. The button is then shown off,
   * greyed out and badged, but can still be pressed to say why.
   */
  permissionDenied?: boolean;
}

export const MicButton: FC<MicButtonProps> = ({
  enabled,
  busy,
  permissionDenied = false,
  ...props
}) => {
  const { t } = useTranslation();
  // A denied device is off, whatever its switch asked for
  const on = enabled && !permissionDenied;
  const Icon = busy ? SpinnerIcon : on ? MicOnSolidIcon : MicOffSolidIcon;
  const label = on
    ? t("mute_microphone_button_label")
    : t("unmute_microphone_button_label");

  return (
    <PermissionDeniedBadge permissionDenied={permissionDenied}>
      <Tooltip
        label={label}
        caption={
          permissionDenied ? t("permissions.no_permission_title") : undefined
        }
      >
        <CpdButton
          iconOnly
          Icon={Icon}
          kind={on ? "secondary" : "primary"}
          role="switch"
          aria-checked={on}
          {...props}
          aria-busy={busy}
          {...(permissionDenied ? { "aria-disabled": true } : {})}
          className={classNames(props.className, {
            [styles.rotate]: !!busy,
          })}
          disabled={!permissionDenied && (props.disabled || busy)}
        />
      </Tooltip>
    </PermissionDeniedBadge>
  );
};

interface PermissionDeniedBadgeProps {
  permissionDenied: boolean;
  children: ReactElement;
}

/** Marks a device's button with an error badge while the app may not use it. */
const PermissionDeniedBadge: FC<PermissionDeniedBadgeProps> = ({
  permissionDenied,
  children,
}) =>
  permissionDenied ? (
    <span className={styles.permissionDenied}>
      {children}
      <ErrorSolidIcon
        className={styles.permissionDeniedBadge}
        width={20}
        height={20}
        aria-hidden
      />
    </span>
  ) : (
    children
  );

/**
 * What a button does is unavailable for now, and why. The button stays
 * reachable and says why on hover, focus and activation, instead of doing it.
 */
export interface Unavailable {
  description: string;
}

interface VideoButtonProps extends ComponentProps<"button"> {
  enabled: boolean;
  busy?: boolean;
  size?: "md" | "lg";
  unavailable?: Unavailable;
  /**
   * Whether the app may not use the camera. The button is then shown off,
   * greyed out and badged, but can still be pressed to say why.
   */
  permissionDenied?: boolean;
}

export const VideoButton: FC<VideoButtonProps> = ({
  enabled,
  busy,
  unavailable,
  permissionDenied = false,
  ...props
}) => {
  const { t } = useTranslation();
  // A denied device is off, whatever its switch asked for
  const on = enabled && !permissionDenied;
  const Icon = busy
    ? SpinnerIcon
    : on
      ? VideoCallSolidIcon
      : VideoCallOffSolidIcon;
  const label = on
    ? t("stop_video_button_label")
    : t("start_video_button_label");

  const button = (
    <CpdButton
      iconOnly
      Icon={Icon}
      kind={on ? "secondary" : "primary"}
      role="switch"
      aria-checked={on}
      {...props}
      aria-busy={busy}
      {...(permissionDenied ? { "aria-disabled": true } : {})}
      className={classNames(props.className, {
        [styles.rotate]: !!busy,
      })}
      disabled={!permissionDenied && (props.disabled || busy)}
    />
  );

  return (
    <PermissionDeniedBadge permissionDenied={permissionDenied}>
      {permissionDenied ? (
        <Tooltip label={label} caption={t("permissions.no_permission_title")}>
          {button}
        </Tooltip>
      ) : (
        <UnavailableTooltip label={label} unavailable={unavailable}>
          {button}
        </UnavailableTooltip>
      )}
    </PermissionDeniedBadge>
  );
};

interface ShareScreenButtonProps extends ComponentPropsWithoutRef<"button"> {
  enabled: boolean;
  size: "md" | "lg";
  unavailable?: Unavailable;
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

interface UnavailableTooltipProps {
  label: string;
  unavailable: Unavailable | undefined;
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

interface SettingsButtonProps extends ComponentPropsWithoutRef<"button"> {
  size?: "md" | "lg";
}

export const SettingsButton: FC<SettingsButtonProps> = (props) => {
  const { t } = useTranslation();
  return (
    <Tooltip label={t("common.settings")}>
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
