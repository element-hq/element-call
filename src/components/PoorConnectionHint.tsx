/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  InfoSolidIcon,
  VideoCallOffSolidIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";
import { Button, Toast } from "@vector-im/compound-web";
import { type ReactNode, type RefObject, useEffect } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";

import { Popover } from "../Popover";
import { type ViewModel } from "../state/ViewModel";
import { useBehavior } from "../useBehavior";
import aboveFooterStyles from "./AboveFooter.module.css";
import styles from "./PoorConnectionHint.module.css";

export interface PoorConnectionHintSnapshot {
  /** The pill is on screen. */
  shown: boolean;
  /**
   * How many times the pill has come up for a connection turning poor. A
   * screen reader reads it out on each; the pill's coming back after a
   * reconnect or a layout that hid it does not count.
   */
  announcements: number;
  /** Its panel is open. */
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  /** The panel's button: turns Low bandwidth mode on. */
  turnOnLowBandwidth: () => void;
}

interface Props {
  vm: ViewModel<PoorConnectionHintSnapshot>;
  /** The height of the footer to sit above, or null while the footer is hidden. */
  footerHeight: number | null;
  /** Has a screen reader read a text out, through the call view's live region. */
  announce: (text: string) => void;
  /** Where focus goes once the panel's button has removed the pill. */
  focusAfterTurnOn?: RefObject<HTMLElement | null>;
}

/**
 * A pill above the call's footer that says the connection is poor, and opens
 * a panel offering Low bandwidth mode.
 */
export function PoorConnectionHint({
  vm,
  footerHeight,
  announce,
  focusAfterTurnOn,
}: Props): ReactNode {
  const { t } = useTranslation();
  const shown = useBehavior(vm.shown$);
  const announcements = useBehavior(vm.announcements$);
  const panelOpen = useBehavior(vm.panelOpen$);
  const setPanelOpen = useBehavior(vm.setPanelOpen$);
  const turnOnLowBandwidth = useBehavior(vm.turnOnLowBandwidth$);

  // A live region on the pill itself would not be read: it is added with it
  useEffect(() => {
    if (announcements > 0) announce(t("poor_connection.announcement"));
  }, [announcements, announce, t]);

  if (!shown) return null;

  return (
    <Popover
      open={panelOpen}
      onOpenChange={(open): void => setPanelOpen(open)}
      title={t("poor_connection.title")}
      side="top"
      trigger={
        <Toast
          Icon={InfoSolidIcon}
          aria-haspopup="dialog"
          tooltip={t("common.more_info")}
          className={aboveFooterStyles.aboveFooter}
          style={
            footerHeight === null ? undefined : { insetBlockEnd: footerHeight }
          }
          data-testid="poor-connection-hint"
        >
          {t("poor_connection.pill")}
        </Toast>
      }
    >
      <p>{t("poor_connection.description")}</p>
      <Button
        size="md"
        Icon={VideoCallOffSolidIcon}
        className={styles.turnOn}
        onClick={(): void => {
          // Render the change now, so that what takes the pill's place exists
          flushSync(turnOnLowBandwidth);
          focusAfterTurnOn?.current?.focus();
        }}
      >
        {t("poor_connection.turn_on_low_bandwidth")}
      </Button>
    </Popover>
  );
}
