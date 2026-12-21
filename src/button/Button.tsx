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

/** Unavailable, and the button's own tooltip says why. */
export interface DescribedUnavailable {
  reason: "described";
  description: string;
}

/**
 * Why what a button does is unavailable for now. The button stays reachable,
 * and pressing it says why instead of doing it:
 * - described: its own tooltip says why.
 * - permissionDenied: the app may not use the device, which is then off. The
 *   button is badged, and the popover the caller wraps it in says why.
 */
export type Unavailable = DescribedUnavailable | { reason: "permissionDenied" };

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

  return (
    <UnavailableTooltip label={label} unavailable={unavailable}>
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

  return (
    <UnavailableTooltip label={label} unavailable={unavailable}>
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
  const { t } = useTranslation();
  const descriptionId = useId();
  const [open, setOpen] = useState(false);
  const [liveRegion, announce] = useAnnouncement();
  if (unavailable === undefined)
    return <Tooltip label={label}>{children}</Tooltip>;

  if (unavailable.reason === "permissionDenied")
    return (
      <span className={styles.permissionDenied}>
        <Tooltip label={label} caption={t("no_permission.title")}>
          {cloneElement(children, {
            "aria-disabled": true,
            disabled: undefined,
          })}
        </Tooltip>
        <ErrorSolidIcon
          className={styles.permissionDeniedBadge}
          width={20}
          height={20}
          // This information is also conveyed by the button's label
          aria-hidden
        />
      </span>
    );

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
