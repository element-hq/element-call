/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Button } from "@vector-im/compound-web";
import { type FC, type ReactElement } from "react";
import { useTranslation } from "react-i18next";

import { Popover } from "../Popover";
import styles from "./NoPermissionPopover.module.css";

export interface NoPermissionPopoverProps {
  /** The device the app may not use. */
  kind: "audio" | "video";
  /**
   * The button over the device's switch, which opens the popover. It must
   * accept a ref and spread its props onto the button.
   */
  trigger: ReactElement;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Takes the user to where they can allow it. Undefined leaves the button out. */
  onUpdateSettings: (() => void) | undefined;
  /** Asks for the device again. Undefined leaves the button out. */
  onTryAgain: (() => void) | undefined;
}

/**
 * From the button, in px: past the footer's padding around its buttons, and
 * a gap beyond it.
 */
const OFFSET_FROM_BUTTON = 28;

/**
 * Says the app may not use the microphone or the camera. Offers to take the
 * user to where they can allow it, or to ask for the device again.
 */
export const NoPermissionPopover: FC<NoPermissionPopoverProps> = ({
  kind,
  trigger,
  open,
  onOpenChange,
  onUpdateSettings,
  onTryAgain,
}) => {
  const { t } = useTranslation();
  return (
    <Popover
      title={t("no_permission.title")}
      trigger={trigger}
      open={open}
      onOpenChange={onOpenChange}
      sideOffset={OFFSET_FROM_BUTTON}
    >
      <p>
        {kind === "video"
          ? t("no_permission.camera_description")
          : t("no_permission.microphone_description")}
      </p>
      {onUpdateSettings && (
        <Button
          className={styles.action}
          kind="secondary"
          size="md"
          onClick={onUpdateSettings}
        >
          {t("action.update_settings")}
        </Button>
      )}
      {onTryAgain && (
        <Button
          className={styles.action}
          kind="secondary"
          size="md"
          onClick={onTryAgain}
        >
          {t("action.try_again")}
        </Button>
      )}
    </Popover>
  );
};
