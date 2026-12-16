/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  autoUpdate,
  flip,
  FloatingFocusManager,
  FloatingPortal,
  offset,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
  useMergeRefs,
  useRole,
} from "@floating-ui/react";
import { CloseIcon } from "@vector-im/compound-design-tokens/assets/web/icons";
import { Button, Heading, IconButton } from "@vector-im/compound-web";
import {
  cloneElement,
  type FC,
  type HTMLProps,
  type ReactElement,
  type Ref,
  useId,
} from "react";
import { useTranslation } from "react-i18next";

import popoverStyles from "../Popover.module.css";
import { useRootElement } from "../RootElementContext";
import styles from "./NoPermissionPopover.module.css";

export interface NoPermissionPopoverProps {
  /** The device the app may not use. */
  device: "microphone" | "camera";
  /** The device's button, which opens the popover. It must spread its props onto the button. */
  trigger: ReactElement<HTMLProps<HTMLElement> & { ref?: Ref<HTMLElement> }>;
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
 *
 * Drawn like `Popover`, but on Floating UI: `Popover`'s Base UI can't be
 * bundled into the component against the host's React.
 */
export const NoPermissionPopover: FC<NoPermissionPopoverProps> = ({
  device,
  trigger,
  open,
  onOpenChange,
  onUpdateSettings,
}) => {
  const { t } = useTranslation();
  const rootElement = useRootElement();
  const titleId = useId();
  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange,
    placement: "top",
    whileElementsMounted: autoUpdate,
    middleware: [offset(OFFSET_FROM_BUTTON), flip(), shift({ padding: 8 })],
  });
  const { getReferenceProps, getFloatingProps } = useInteractions([
    useClick(context),
    useDismiss(context),
    useRole(context, { role: "dialog" }),
  ]);
  const triggerRef = useMergeRefs([refs.setReference, trigger.props.ref]);

  return (
    <>
      {cloneElement(
        trigger,
        getReferenceProps({ ...trigger.props, ref: triggerRef }),
      )}
      {open && (
        <FloatingPortal root={rootElement}>
          <FloatingFocusManager context={context} modal={false}>
            <div
              ref={refs.setFloating}
              style={floatingStyles}
              className={popoverStyles.popover}
              aria-labelledby={titleId}
              {...getFloatingProps()}
            >
              <div className={popoverStyles.title}>
                <Heading
                  id={titleId}
                  as="h3"
                  type="body"
                  weight="semibold"
                  size="lg"
                >
                  {t("permissions.no_permission_title")}
                </Heading>
                <IconButton
                  kind="secondary"
                  size="28px"
                  aria-label={t("action.close")}
                  onClick={() => onOpenChange(false)}
                >
                  <CloseIcon />
                </IconButton>
              </div>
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
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </>
  );
};
