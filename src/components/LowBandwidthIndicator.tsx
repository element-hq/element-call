/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { VideoCallOffSolidIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import { Toast } from "@vector-im/compound-web";
import { type ReactNode, type Ref, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { type LowBandwidthIndicatorViewModel } from "../state/LowBandwidthIndicatorViewModel";
import styles from "./LowBandwidthIndicator.module.css";

interface Props {
  vm: LowBandwidthIndicatorViewModel;
  /** Where focus goes once Cancel has removed the indicator, and itself. */
  focusAfterCancel?: RefObject<HTMLElement | null>;
  /** The Cancel button, for focus to land on once the mode is turned on elsewhere. */
  focusRef?: Ref<HTMLButtonElement>;
}

/** A pill above the call's footer that says the call is in Low bandwidth mode. */
export function LowBandwidthIndicator({
  vm,
  focusAfterCancel,
  focusRef,
}: Props): ReactNode {
  const { t } = useTranslation();

  return (
    <Toast Icon={VideoCallOffSolidIcon} data-testid="low-bandwidth-indicator">
      <span>{t("low_bandwidth_mode.indicator")}</span>
      <button
        ref={focusRef}
        type="button"
        className={styles.cancel}
        onClick={(): void => {
          vm.cancel();
          focusAfterCancel?.current?.focus();
        }}
        aria-label={t("low_bandwidth_mode.indicator_cancel_label")}
      >
        {t("low_bandwidth_mode.indicator_cancel")}
      </button>
    </Toast>
  );
}
