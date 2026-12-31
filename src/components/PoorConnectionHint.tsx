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
import { type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";

import { Popover } from "../Popover";
import { type PoorConnectionHintViewModel } from "../state/PoorConnectionHintViewModel";
import { useBehavior } from "../useBehavior";
import styles from "./PoorConnectionHint.module.css";

interface Props {
  vm: PoorConnectionHintViewModel;
  /**
   * Element that should receive focus after turning on low bandwidth mode.
   */
  focusAfterTurnOn?: RefObject<HTMLElement | null>;
}

/**
 * A pill above the call's footer that says the connection is poor, and opens
 * a panel offering Low bandwidth mode.
 */
export function PoorConnectionHint({ vm, focusAfterTurnOn }: Props): ReactNode {
  const { t } = useTranslation();
  const panelOpen = useBehavior(vm.panelOpen$);

  return (
    <Popover
      open={panelOpen}
      onOpenChange={vm.setPanelOpen}
      title={t("poor_connection.title")}
      side="top"
      trigger={
        <Toast
          Icon={InfoSolidIcon}
          aria-haspopup="dialog"
          tooltip={t("common.more_info")}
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
          flushSync(vm.turnOnLowBandwidth);
          focusAfterTurnOn?.current?.focus();
        }}
      >
        {t("poor_connection.turn_on_low_bandwidth")}
      </Button>
    </Popover>
  );
}
