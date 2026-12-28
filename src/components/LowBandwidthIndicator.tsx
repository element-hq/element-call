/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { VideoCallOffSolidIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import { Toast } from "@vector-im/compound-web";
import classNames from "classnames";
import { type ReactNode, type Ref, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { type ViewModel } from "../state/ViewModel";
import { useBehavior } from "../useBehavior";
import aboveFooterStyles from "./AboveFooter.module.css";
import styles from "./LowBandwidthIndicator.module.css";

export interface LowBandwidthIndicatorSnapshot {
  /** Whether the call is in Low bandwidth mode, in a window big enough to say so. */
  shown: boolean;
  /** Whether it takes a row of its own between the tile and the footer. */
  inline: boolean;
  /** Turns the mode off; undefined where the host hides the call's controls. */
  cancel: (() => void) | undefined;
}

interface Props {
  vm: ViewModel<LowBandwidthIndicatorSnapshot>;
  /** The height of the footer to sit above, or null while the footer is hidden. */
  footerHeight: number | null;
  /** Where focus goes once Cancel has removed the indicator, and itself. */
  focusAfterCancel?: RefObject<HTMLElement | null>;
  /** The Cancel button, for focus to land on once the mode is turned on elsewhere. */
  cancelRef?: Ref<HTMLButtonElement>;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

/** A pill above the call's footer that says the call is in Low bandwidth mode. */
export function LowBandwidthIndicator({
  vm,
  footerHeight,
  focusAfterCancel,
  cancelRef,
  className,
  ref,
}: Props): ReactNode {
  const { t } = useTranslation();
  const shown = useBehavior(vm.shown$);
  const inline = useBehavior(vm.inline$);
  const cancel = useBehavior(vm.cancel$);
  if (!shown) return null;

  return (
    <Toast
      Icon={VideoCallOffSolidIcon}
      ref={ref}
      className={classNames(
        inline ? styles.inline : aboveFooterStyles.aboveFooter,
        className,
      )}
      style={
        inline || footerHeight === null
          ? undefined
          : { insetBlockEnd: footerHeight }
      }
      data-testid="low-bandwidth-indicator"
    >
      <span>{t("low_bandwidth_mode.indicator")}</span>
      {cancel && (
        <button
          ref={cancelRef}
          type="button"
          className={styles.cancel}
          onClick={(): void => {
            cancel();
            focusAfterCancel?.current?.focus();
          }}
          aria-label={t("low_bandwidth_mode.indicator_cancel_label")}
        >
          {t("low_bandwidth_mode.indicator_cancel")}
        </button>
      )}
    </Toast>
  );
}
