/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Popover as BUIPopover } from "@base-ui/react/popover";
import { CloseIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import { Heading, IconButton } from "@vector-im/compound-web";
import classNames from "classnames";
import { type FC, type ReactElement, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import styles from "./Popover.module.css";
import { useRootElement } from "./RootElementContext";

export interface PopoverProps {
  /**
   * The popover title.
   */
  title: string;
  /**
   * The button that opens the popover. This must be a component that accepts a
   * ref and spreads props.
   *
   * https://base-ui.com/react/handbook/composition
   */
  trigger: ReactElement;
  /**
   * Whether the popover is open.
   */
  open: boolean;
  /**
   * Event handler called when the user tries to open or close the popover.
   */
  onOpenChange: (open: boolean) => void;
  /**
   * The popover contents.
   */
  children: ReactNode;
  className?: string;
  /**
   * The side of the trigger on which to place the popover. Note that the menu
   * may still end up on a different side than the one you request if there
   * isn't enough space.
   * @default bottom
   */
  side?: "top" | "bottom" | "left" | "right" | "inline-end" | "inline-start";
  /**
   * The edge along which the popover and trigger will be aligned.
   * @default center
   */
  align?: "start" | "center" | "end";
  /**
   * The distance between the trigger and the popover, in px.
   * @default 8
   */
  sideOffset?: number;
}

/**
 * A popover opened by pressing a button.
 */
export const Popover: FC<PopoverProps> = ({
  title,
  trigger,
  open,
  onOpenChange,
  children,
  className,
  side,
  align,
  sideOffset = 8,
}) => {
  const { t } = useTranslation();
  const rootElement = useRootElement();
  return (
    <BUIPopover.Root open={open} onOpenChange={onOpenChange}>
      <BUIPopover.Trigger render={trigger} />
      <BUIPopover.Portal container={rootElement}>
        <BUIPopover.Positioner
          sideOffset={sideOffset}
          side={side}
          align={align}
        >
          <BUIPopover.Popup className={classNames(styles.popover, className)}>
            <div className={styles.title}>
              <BUIPopover.Title
                render={
                  <Heading as="h3" type="body" weight="semibold" size="lg">
                    {title}
                  </Heading>
                }
              />
              <BUIPopover.Close
                render={
                  <IconButton
                    kind="secondary"
                    size="28px"
                    aria-label={t("action.close")}
                  >
                    <CloseIcon />
                  </IconButton>
                }
              />
            </div>
            {children}
          </BUIPopover.Popup>
        </BUIPopover.Positioner>
      </BUIPopover.Portal>
    </BUIPopover.Root>
  );
};
