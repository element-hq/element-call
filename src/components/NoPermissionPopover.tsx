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
  device: "microphone" | "camera";
  /**
   * The device's button, which opens the popover. It must accept a ref and
   * spread its props onto the button.
   */
  trigger: ReactElement;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Takes the user to where they can allow it. Undefined leaves the button out. */
  onUpdateSettings: (() => void) | undefined;
}

/**
 * From the button, in px: past the footer's padding around its buttons, and
 * a gap beyond it.
 */
const OFFSET_FROM_BUTTON = 28;

/**
 * Says the app may not use the microphone or the camera, and offers to take
 * the user to where they can allow it.
 */
export const NoPermissionPopover: FC<NoPermissionPopoverProps> = ({
  device,
  trigger,
  open,
  onOpenChange,
  onUpdateSettings,
}) => {
  const { t } = useTranslation();
  return (
    <Popover
      title={t("permissions.no_permission_title")}
      trigger={trigger}
      open={open}
      onOpenChange={onOpenChange}
      side="top"
      sideOffset={OFFSET_FROM_BUTTON}
    >
      <p>
        {device === "camera"
          ? t("permissions.camera_description")
          : t("permissions.microphone_description")}
      </p>
      {onUpdateSettings && (
        <Button
          className={styles.updateSettings}
          kind="secondary"
          size="md"
          onClick={onUpdateSettings}
        >
          {t("action.update_settings")}
        </Button>
      )}
    </Popover>
  );
};
